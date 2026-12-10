"""Request limits for costly HTTP endpoints."""
from collections import OrderedDict
from dataclasses import dataclass
from math import ceil
from re import compile
from tempfile import TemporaryFile
from time import monotonic

from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from backend.app.core.config import settings

from backend.app.core.client_ip import request_client_ip


@dataclass(frozen=True)
class Limit:
    capacity: int
    refill_per_second: float


LOGIN = Limit(10, 10 / 60)
LIVE = Limit(20, 8)
PHOTO = Limit(10, 10 / 60)
VIDEO = Limit(3, 3 / 60)
CHAT_FILES = Limit(20, 20 / 60)
# Allow 1 MiB of multipart metadata on top of the attachment limit.
MAX_CHAT_REQUEST_BYTES = (settings.CHAT_ATTACHMENT_MAX_MB + 1) * 1024 * 1024
CHAT_FILE_ROUTES = compile(
    r"/(?:(?:whatscat/groups|classroom)/[^/]+/attachments"
    r"|student-portal/classmates/[^/]+/attachments(?:/[^/]+/office)?)"
)

ROUTE_LIMITS = {
    "/auth/login": ("login", LOGIN),
    "/auth/register": ("registration", LOGIN),
    "/recognition/process": ("live", LIVE),
    "/recognition/analyze-frame": ("live", LIVE),
    "/student-portal/face/match": ("student-face-check", LIVE),
    "/recognition/detect": ("live", LIVE),
    "/recognition/debug/detect": ("live", LIVE),
    "/detection/photo": ("photo", PHOTO),
    "/attendance/recognize-frame": ("photo", PHOTO),
    "/attendance/recognize-image": ("photo", PHOTO),
    "/media-attendance/analyze-image": ("photo", PHOTO),
    "/media-attendance/image": ("photo", PHOTO),
    "/media-attendance/image-attendance": ("photo", PHOTO),
    "/media-attendance/image/preview": ("photo", PHOTO),
    "/media-attendance/video": ("video", VIDEO),
    "/media-attendance/video-attendance": ("video", VIDEO),
}


class RequestRateLimit:
    def __init__(self, app: ASGIApp, *, api_prefix: str, enable_rate_limits: bool = True):
        self.app = app
        self.enable_rate_limits = enable_rate_limits
        self.prefixes = sorted({api_prefix, "/api"}, key=len, reverse=True)
        self.buckets: OrderedDict[tuple[str, str], tuple[float, float]] = OrderedDict()

    def retry_after(self, key: tuple[str, str], limit: Limit, now: float) -> int:
        tokens, updated = self.buckets.pop(key, (limit.capacity, now))
        tokens = min(limit.capacity, tokens + (now - updated) * limit.refill_per_second)
        allowed = tokens >= 1
        self.buckets[key] = (tokens - 1 if allowed else tokens, now)
        if len(self.buckets) > 16_384:
            self.buckets.popitem(last=False)
        return 0 if allowed else ceil((1 - tokens) / limit.refill_per_second)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return

        path = scope["path"].rstrip("/")
        route = next((path[len(prefix):] for prefix in self.prefixes if path.startswith(prefix + "/")), "")
        chat_file_request = CHAT_FILE_ROUTES.fullmatch(route) is not None
        rule = ("chat-files", CHAT_FILES) if chat_file_request else ROUTE_LIMITS.get(route)
        if self.enable_rate_limits and rule:
            group, limit = rule
            host = request_client_ip(scope) or "unknown"
            wait = self.retry_after((host, group), limit, monotonic())
            if wait:
                response = JSONResponse(
                    {"detail": "Too many requests. Try again shortly."},
                    status_code=429,
                    headers={"Retry-After": str(wait), "Cache-Control": "no-store"},
                )
                await response(scope, receive, send)
                return

        if chat_file_request:
            await self._receive_chat_body(scope, receive, send)
        else:
            await self.app(scope, receive, send)

    async def _receive_chat_body(self, scope: Scope, receive: Receive, send: Send) -> None:
        too_large = JSONResponse(
            {"detail": f"The request is too large. Choose a file of {settings.CHAT_ATTACHMENT_MAX_MB} MB or less."},
            status_code=413,
            headers={"Cache-Control": "no-store"},
        )
        length = Headers(scope=scope).get("content-length", "")
        if length.isascii() and length.isdecimal():
            digits = length.lstrip("0") or "0"
            if len(digits) > len(str(MAX_CHAT_REQUEST_BYTES)) or int(digits) > MAX_CHAT_REQUEST_BYTES:
                await too_large(scope, receive, send)
                return

        # Check the entire body before the multipart parser allocates upload files.
        # Buffer to a temporary file so concurrent uploads use bounded memory.
        with TemporaryFile() as body:
            size = 0
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                chunk = message.get("body", b"")
                size += len(chunk)
                if size > MAX_CHAT_REQUEST_BYTES:
                    await too_large(scope, receive, send)
                    return
                if chunk:
                    await run_in_threadpool(body.write, chunk)
                if not message.get("more_body", False):
                    break

            await run_in_threadpool(body.seek, 0)
            remaining = size
            finished = False

            async def replay() -> Message:
                nonlocal remaining, finished
                if finished:
                    return await receive()
                chunk = await run_in_threadpool(body.read, min(remaining, 64 * 1024))
                remaining -= len(chunk)
                finished = remaining == 0
                return {"type": "http.request", "body": chunk, "more_body": not finished}

            await self.app(scope, replay, send)
