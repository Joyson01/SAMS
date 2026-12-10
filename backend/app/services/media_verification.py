"""Capture-time metadata and lecture-session timing checks for attendance media.

Metadata is evidence, not proof. EXIF, XMP and container dates can be edited or
stripped, and messaging apps (WhatsApp and others) usually remove them. These
checks therefore only ever *flag* media; a person decides, and every decision to
use flagged media is recorded with a reason.

Times that are never treated as the capture time: upload time, file system
modification time, EXIF ``DateTime`` (last modification) and a bare video
container ``creation_time`` without any camera tags (editors reset it on export).
"""

from __future__ import annotations

import io
import json
import re
import shutil
import subprocess
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from PIL import Image, UnidentifiedImageError

from backend.app.core.clock import institution_tz, session_datetime

VERIFIED = "VERIFIED"
TIME_MISMATCH = "TIME_MISMATCH"
DATE_MISMATCH = "DATE_MISMATCH"
METADATA_UNAVAILABLE = "METADATA_UNAVAILABLE"
TIMEZONE_UNCERTAIN = "TIMEZONE_UNCERTAIN"
METADATA_INCONSISTENT = "METADATA_INCONSISTENT"
LIVE_CAPTURE = "LIVE_CAPTURE"

STATUSES = (VERIFIED, TIME_MISMATCH, DATE_MISMATCH, METADATA_UNAVAILABLE,
            TIMEZONE_UNCERTAIN, METADATA_INCONSISTENT, LIVE_CAPTURE)
ACCEPTED_WITHOUT_OVERRIDE = {VERIFIED, LIVE_CAPTURE}

# Header bytes the browser sends from the original photo (the upload itself is resized).
HEADER_BYTES = 256 * 1024
# Two recorded times that should agree may differ by this much before we call them inconsistent.
_AGREEMENT = timedelta(minutes=2)
# Allowed camera-clock drift into the future relative to the server clock.
_FUTURE_SKEW = timedelta(minutes=5)

_EDITORS = re.compile(
    r"photoshop|lightroom|snapseed|gimp|picsart|canva|facetune|vsco|pixlr|"
    r"affinity|luminar|whatsapp|lavf|ffmpeg|handbrake|capcut|inshot|kinemaster|premiere",
    re.IGNORECASE,
)
_XMP_DATES = {
    "xmp_create": rb"xmp:CreateDate(?:=\"|>)([^\"<]+)",
    "xmp_original": rb"exif:DateTimeOriginal(?:=\"|>)([^\"<]+)",
    "xmp_photoshop": rb"photoshop:DateCreated(?:=\"|>)([^\"<]+)",
    "xmp_modify": rb"xmp:ModifyDate(?:=\"|>)([^\"<]+)",
}
_XMP_TOOL = rb"xmp:CreatorTool(?:=\"|>)([^\"<]+)"


@dataclass
class CaptureInfo:
    """What the file says about when and how it was captured. Never holds GPS coordinates."""

    media_type: str
    captured_at: Optional[datetime] = None  # aware when the offset is known, else naive local
    tz_known: bool = False
    source: Optional[str] = None
    times: dict[str, str] = field(default_factory=dict)  # every timestamp found, as written
    device: Optional[str] = None
    software: Optional[str] = None
    has_gps: bool = False
    width: Optional[int] = None
    height: Optional[int] = None
    file_format: Optional[str] = None
    duration_sec: Optional[float] = None
    size_bytes: Optional[int] = None
    problems: list[str] = field(default_factory=list)

    def summary(self) -> dict[str, Any]:
        return {
            "media_type": self.media_type,
            "captured_at": self.captured_at.isoformat() if self.captured_at else None,
            "timezone_known": self.tz_known,
            "capture_source": self.source,
            "times": dict(self.times),
            "device": self.device,
            "software": self.software,
            "gps_present": self.has_gps,  # coordinates are never stored or returned
            "width": self.width,
            "height": self.height,
            "format": self.file_format,
            "duration_sec": self.duration_sec,
            "size_bytes": self.size_bytes,
        }


# ---------------------------------------------------------------------------
# Parsing helpers


def _clean(value: Any, limit: int = 80) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, bytes):
        value = value.decode("utf-8", "replace")
    text = str(value).replace("\x00", "").strip()
    return text[:limit] or None


def _parse_exif_time(value: Optional[str], offset: Optional[str] = None) -> Optional[datetime]:
    """Parse ``YYYY:MM:DD HH:MM:SS`` with an optional ``+05:30`` offset."""
    if not value or value.startswith("0000"):
        return None
    try:
        parsed = datetime.strptime(value[:19], "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None
    if offset:
        match = re.fullmatch(r"([+-])(\d{2}):?(\d{2})", offset.strip())
        if match:
            sign = 1 if match.group(1) == "+" else -1
            delta = timedelta(hours=int(match.group(2)), minutes=int(match.group(3)))
            return parsed.replace(tzinfo=timezone(sign * delta))
    return parsed


def _parse_iso(value: Optional[str]) -> Optional[datetime]:
    """Parse ISO-8601 dates as written by XMP and video containers."""
    if not value:
        return None
    text = value.strip().replace("Z", "+00:00")
    text = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", text)  # +0530 -> +05:30
    text = re.sub(r"^(\d{4}):(\d{2}):(\d{2})", r"\1-\2-\3", text)  # 2026:12:10 -> 2026-12-10
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def _exif_from_jpeg_header(header: bytes) -> Optional[Image.Exif]:
    """Read the EXIF block from a JPEG prefix without needing the image data."""
    if not header.startswith(b"\xff\xd8"):
        return None
    pos = 2
    while pos + 4 <= len(header):
        if header[pos] != 0xFF:
            return None
        marker = header[pos + 1]
        if marker in (0xD9, 0xDA):  # end of image / start of scan: no more metadata
            return None
        length = int.from_bytes(header[pos + 2:pos + 4], "big")
        segment = header[pos + 4:pos + 2 + length]
        if marker == 0xE1 and segment.startswith(b"Exif\x00\x00"):
            exif = Image.Exif()
            exif.load(segment)
            return exif
        pos += 2 + length
    return None


def _apply_exif(info: CaptureInfo, exif: Image.Exif) -> None:
    ifd = exif.get_ifd(0x8769)  # Exif sub-IFD
    original = _clean(ifd.get(0x9003), 32)
    digitized = _clean(ifd.get(0x9004), 32)
    modified = _clean(exif.get(0x0132), 32)
    offset_original = _clean(ifd.get(0x9011), 8)
    offset_digitized = _clean(ifd.get(0x9012), 8)
    offset_modified = _clean(ifd.get(0x9010), 8)
    for key, value in (("exif_original", original), ("exif_digitized", digitized), ("exif_modified", modified)):
        if value:
            info.times[key] = value
    for key, value in (("exif_offset_original", offset_original), ("exif_offset", offset_modified)):
        if value:
            info.times[key] = value
    make, model = _clean(exif.get(0x010F), 40), _clean(exif.get(0x0110), 40)
    if make or model:
        # Many cameras repeat the make in the model ("Apple" + "iPhone 15" vs "Canon" + "Canon EOS R6").
        info.device = model if make and model and model.lower().startswith(make.lower()) else " ".join(p for p in (make, model) if p)
    info.software = info.software or _clean(exif.get(0x0131))
    info.has_gps = info.has_gps or bool(exif.get_ifd(0x8825))
    info.width = info.width or ifd.get(0xA002)
    info.height = info.height or ifd.get(0xA003)

    captured = _parse_exif_time(original, offset_original)
    if captured is None and digitized:
        captured = _parse_exif_time(digitized, offset_digitized)
        info.source = "EXIF DateTimeDigitized" if captured else None
    elif captured is not None:
        info.source = "EXIF DateTimeOriginal"
    if captured is not None:
        info.captured_at = captured
        info.tz_known = captured.tzinfo is not None
        other = _parse_exif_time(digitized, offset_digitized or offset_original)
        if original and other and abs(_naive(other) - _naive(captured)) > _AGREEMENT:
            info.problems.append("The original and digitized times in EXIF differ.")
        changed = _parse_exif_time(modified, offset_modified or offset_original)
        if changed and _naive(changed) + _AGREEMENT < _naive(captured):
            info.problems.append("EXIF says the file was modified before it was taken.")


def _apply_xmp(info: CaptureInfo, header: bytes) -> None:
    found: dict[str, datetime] = {}
    for key, pattern in _XMP_DATES.items():
        match = re.search(pattern, header)
        if match:
            raw = _clean(match.group(1), 40)
            info.times[key] = raw
            parsed = _parse_iso(raw)
            if parsed:
                found[key] = parsed
    tool = re.search(_XMP_TOOL, header)
    if tool:
        info.software = info.software or _clean(tool.group(1))
    xmp_capture = found.get("xmp_original") or found.get("xmp_create") or found.get("xmp_photoshop")
    if xmp_capture is None:
        return
    if info.captured_at is None:
        info.captured_at = xmp_capture
        info.tz_known = xmp_capture.tzinfo is not None
        info.source = "XMP"
    elif abs(_naive(xmp_capture) - _naive(info.captured_at)) > _AGREEMENT and (
        (xmp_capture.tzinfo is None) == (info.captured_at.tzinfo is None)
    ):
        info.problems.append("The XMP and EXIF capture times differ.")


def _naive(value: datetime) -> datetime:
    return value.replace(tzinfo=None) if value.tzinfo is None else value.astimezone(timezone.utc).replace(tzinfo=None)


def _exiftool(path_or_bytes: bytes | str) -> Optional[dict[str, Any]]:
    """Optional fallback for formats Pillow cannot read (HEIC). Returns None when unavailable."""
    tool = shutil.which("exiftool")
    if not tool:
        return None
    args = [tool, "-json", "-G0", "-n", "-q", "-api", "LargeFileSupport=1"]
    try:
        if isinstance(path_or_bytes, bytes):
            done = subprocess.run(args + ["-"], input=path_or_bytes, capture_output=True, timeout=15, check=False)
        else:
            done = subprocess.run(args + ["--", path_or_bytes], capture_output=True, timeout=30, check=False)
        rows = json.loads(done.stdout or b"[]")
    except (OSError, subprocess.SubprocessError, ValueError):
        return None
    return rows[0] if rows else None


def _apply_exiftool(info: CaptureInfo, tags: dict[str, Any]) -> None:
    def tag(*names: str) -> Optional[str]:
        for name in names:
            for key, value in tags.items():
                if key.split(":")[-1] == name and value not in (None, ""):
                    return _clean(value, 40)
        return None

    original, offset = tag("DateTimeOriginal"), tag("OffsetTimeOriginal")
    if original:
        info.times["exif_original"] = original
        captured = _parse_exif_time(original, offset)
        if captured:
            info.captured_at, info.tz_known, info.source = captured, captured.tzinfo is not None, "EXIF DateTimeOriginal"
    make, model = tag("Make"), tag("Model")
    info.device = info.device or (" ".join(p for p in (make, model) if p) or None)
    info.software = info.software or tag("Software", "CreatorTool")
    info.has_gps = info.has_gps or any(key.split(":")[-1].startswith("GPS") for key in tags)


# ---------------------------------------------------------------------------
# Public extraction


def read_image_metadata(header: bytes, *, size_bytes: Optional[int] = None) -> CaptureInfo:
    """Extract capture metadata from the first bytes of an original photo."""
    info = CaptureInfo(media_type="IMAGE", size_bytes=size_bytes)
    header = header[:HEADER_BYTES]
    exif = None
    try:
        exif = _exif_from_jpeg_header(header)
        if exif is not None:
            info.file_format = "JPEG"
        else:
            with Image.open(io.BytesIO(header)) as image:
                info.file_format = image.format
                info.width, info.height = image.size
                exif = image.getexif()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        pass
    if exif:
        _apply_exif(info, exif)
    _apply_xmp(info, header)
    if info.captured_at is None and info.file_format is None:
        tags = _exiftool(header)  # e.g. HEIC originals, when exiftool is installed
        if tags:
            info.file_format = _clean(tags.get("File:FileType"), 16)
            _apply_exiftool(info, tags)
    return info


def read_video_metadata(path: str, *, size_bytes: Optional[int] = None) -> CaptureInfo:
    """Extract capture metadata from a stored video with ffprobe (exiftool as fallback)."""
    info = CaptureInfo(media_type="VIDEO", size_bytes=size_bytes)
    probe = None
    tool = shutil.which("ffprobe")
    if tool:
        try:
            done = subprocess.run(
                [tool, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--", path],
                capture_output=True, timeout=60, check=False,
            )
            probe = json.loads(done.stdout or b"{}")
        except (OSError, subprocess.SubprocessError, ValueError):
            probe = None
    if not probe:
        tags = _exiftool(path)
        if tags:
            _apply_exiftool(info, tags)
            created = _parse_iso(_clean(tags.get("QuickTime:CreationDate"), 40))
            if created:
                info.captured_at, info.tz_known, info.source = created, created.tzinfo is not None, "QuickTime CreationDate"
        return info  # no reader installed or unreadable: the capture time stays unknown

    fmt = probe.get("format") or {}
    tags = {str(k).lower(): v for k, v in (fmt.get("tags") or {}).items()}
    info.file_format = _clean(fmt.get("format_name"), 32)
    try:
        info.duration_sec = round(float(fmt.get("duration")), 2)
    except (TypeError, ValueError):
        pass
    video = next((s for s in probe.get("streams", []) if s.get("codec_type") == "video"), {})
    info.width, info.height = video.get("width"), video.get("height")
    for stream in probe.get("streams", []):
        for key, value in (stream.get("tags") or {}).items():
            tags.setdefault(str(key).lower(), value)

    make = _clean(tags.get("com.apple.quicktime.make") or tags.get("make"), 40)
    model = _clean(tags.get("com.apple.quicktime.model") or tags.get("model"), 40)
    android = _clean(tags.get("com.android.version"), 16)
    info.device = " ".join(p for p in (make, model) if p) or (f"Android {android}" if android else None)
    info.software = _clean(tags.get("com.apple.quicktime.software") or tags.get("encoder") or tags.get("software"))
    info.has_gps = any(k in tags for k in ("location", "com.apple.quicktime.location.iso6709", "location-eng"))

    apple = _clean(tags.get("com.apple.quicktime.creationdate"), 40)
    container = _clean(tags.get("creation_time"), 40)
    if apple:
        info.times["quicktime_creationdate"] = apple
    if container:
        info.times["container_creation_time"] = container
    apple_time, container_time = _parse_iso(apple), _parse_iso(container)
    if apple_time:
        info.captured_at, info.tz_known, info.source = apple_time, apple_time.tzinfo is not None, "QuickTime CreationDate"
        if container_time and container_time.tzinfo and apple_time.tzinfo and abs(container_time - apple_time) > _AGREEMENT:
            info.problems.append("The QuickTime and container creation times differ.")
    elif container_time and (make or model or android):
        # Phone cameras write the recording start here (UTC). Without camera tags it is
        # usually the time an editor or messaging app re-saved the file, so it is ignored.
        info.captured_at, info.tz_known, info.source = container_time, container_time.tzinfo is not None, "Container creation_time"
    return info


# ---------------------------------------------------------------------------
# Timing verification


def _duration_text(delta: timedelta) -> str:
    minutes = int(abs(delta).total_seconds() // 60)
    days, rest = divmod(minutes, 1440)
    hours, mins = divmod(rest, 60)
    parts = []
    if days:
        parts.append(f"{days} day{'s' if days != 1 else ''}")
    if hours:
        parts.append(f"{hours} hour{'s' if hours != 1 else ''}")
    if mins or not parts:
        parts.append(f"{mins} minute{'s' if mins != 1 else ''}")
    return " ".join(parts)


def verify_capture(
    info: Optional[CaptureInfo],
    *,
    session_date: date,
    start: time,
    end: time,
    tolerance_minutes: int,
    now: Optional[datetime] = None,
    live: bool = False,
) -> dict[str, Any]:
    """Compare a capture time with a lecture's scheduled window in the institution's timezone."""
    tz = institution_tz()
    now = now or datetime.now(timezone.utc)
    tolerance = timedelta(minutes=tolerance_minutes)
    scheduled_start, scheduled_end = session_datetime(session_date, start), session_datetime(session_date, end)
    window_start, window_end = scheduled_start - tolerance, scheduled_end + tolerance
    result: dict[str, Any] = {
        "status": METADATA_UNAVAILABLE,
        "session": {"date": session_date.isoformat(), "start": scheduled_start.isoformat(), "end": scheduled_end.isoformat(),
                    "timezone": str(tz)},
        "tolerance_minutes": tolerance_minutes,
        "captured_at": None,
        "capture_source": None,
        "timezone_assumed": False,
        "difference_minutes": 0,
        "message": "",
        "notes": [],
        "server_time": now.astimezone(timezone.utc).isoformat(),
    }
    notes: list[str] = result["notes"]
    result["edited"] = bool(info is not None and info.software and _EDITORS.search(info.software))
    if result["edited"]:
        notes.append(f"Saved by {info.software}; the file may have been edited or re-shared.")

    if live:
        captured, result["capture_source"] = now.astimezone(tz), "Server clock (in-app camera)"
    else:
        if info is None or info.captured_at is None:
            result["message"] = ("No original capture time was found. Files shared through messaging apps, "
                                 "screenshots and downloads often lose it, so the upload time is not used instead.")
            return result
        captured = info.captured_at
        result["capture_source"] = info.source
        if captured.tzinfo is None:
            captured = captured.replace(tzinfo=tz)
            result["timezone_assumed"] = True
        captured = captured.astimezone(tz)
    result["captured_at"] = captured.isoformat()

    problems = list(info.problems) if (info is not None and not live) else []
    if not live and captured > now + _FUTURE_SKEW:
        problems.append("The capture time is later than the server's current time.")
    if problems:
        result.update(status=METADATA_INCONSISTENT, message=" ".join(problems))
        return result

    if info is not None and info.duration_sec and not live:
        clip_end = captured + timedelta(seconds=info.duration_sec)
    else:
        clip_end = captured
    if captured.date() != session_date:
        status = DATE_MISMATCH
    elif captured < window_start or clip_end > window_end:
        status = TIME_MISMATCH
    elif live:
        status = LIVE_CAPTURE
    elif result["timezone_assumed"]:
        status = TIMEZONE_UNCERTAIN
    else:
        status = VERIFIED
    result["status"] = status

    if captured < scheduled_start:
        delta = scheduled_start - captured
        result["difference_minutes"] = -int(delta.total_seconds() // 60)
        result["message"] = f"{_duration_text(delta)} before the session started."
    elif clip_end > scheduled_end:
        delta = clip_end - scheduled_end
        result["difference_minutes"] = int(delta.total_seconds() // 60)
        what = "The recording ends" if clip_end != captured else "Captured"
        result["message"] = f"{what} {_duration_text(delta)} after the session ended."
    else:
        result["message"] = "Captured during the scheduled session."
    if status == TIMEZONE_UNCERTAIN:
        result["message"] += (" The file has no timezone, so its time was read as "
                              f"{tz} local time.")
    if status == DATE_MISMATCH:
        result["message"] = f"Captured on {captured.date().isoformat()}; the session is on {session_date.isoformat()}. " + result["message"]
    return result


def needs_override(verification: dict[str, Any], reuse: list[dict[str, Any]] | None = None) -> bool:
    return verification.get("status") not in ACCEPTED_WITHOUT_OVERRIDE or bool(verification.get("edited")) or any(
        item.get("kind") == "OTHER_SESSION" for item in (reuse or [])
    )


# ---------------------------------------------------------------------------
# Near-duplicate detection


def difference_hash(image_bgr) -> str:
    """64-bit dHash as 16 hex characters; robust to resizing and recompression."""
    import cv2

    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY) if image_bgr.ndim == 3 else image_bgr
    small = cv2.resize(gray, (9, 8), interpolation=cv2.INTER_AREA)
    bits = (small[:, 1:] > small[:, :-1]).flatten()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return f"{value:016x}"


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")
