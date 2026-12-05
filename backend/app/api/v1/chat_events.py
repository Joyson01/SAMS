"""Authenticated, conversation-scoped live notifications for the SAMS chat."""
import asyncio
from collections import defaultdict

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from backend.app.api.v1.classmates import chat_members
from backend.app.api.v1.classroom import visible_classes
from backend.app.core.security import _resolve_user
from backend.app.database.session import get_session_factory
from backend.app.models.entities import ClassSection

router = APIRouter()
listeners = defaultdict(set)


def channel(kind, first, second=None):
    return (kind, *sorted([first, second])) if second else (kind, first)


def publish(key, event):
    for queue in listeners.get(key, ()):
        if not queue.full():
            queue.put_nowait(event)


async def authorize(token, kind, target):
    async with get_session_factory()() as db:
        user = await _resolve_user(token, db)
        if kind == "group":
            from backend.app.api.v1.chat_groups import access
            await access(db, user, target)
            return channel(kind, target)
        if kind == "private" and user.role == "STUDENT":
            own, peer = await chat_members(db, user, target)
            return channel(kind, own, peer.id)
        if kind == "class" and user.role in {"STUDENT", "ADMIN", "FACULTY", "HOD"}:
            if await db.scalar(visible_classes(user).where(ClassSection.id == target)):
                return channel(kind, target)
        raise HTTPException(403)


@router.websocket("/whatscat/live/{kind}/{target}")
async def live(socket: WebSocket, kind: str, target: str):
    await socket.accept()
    queue = asyncio.Queue(maxsize=8)
    key = None
    try:
        token = await asyncio.wait_for(socket.receive_text(), 8)
        key = await authorize(token, kind, target)
        listeners[key].add(queue)
        await socket.send_json({"type": "ready"})
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), 25)
            except asyncio.TimeoutError:
                event = "heartbeat"
            if await authorize(token, kind, target) != key:
                raise HTTPException(403)
            await socket.send_json({"type": event})
    except (HTTPException, asyncio.TimeoutError, ValueError):
        await socket.close(code=1008)
    except (WebSocketDisconnect, OSError):
        pass
    finally:
        if key is not None:
            listeners[key].discard(queue)
            if not listeners[key]:
                del listeners[key]
