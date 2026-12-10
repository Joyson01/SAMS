"""Attendance media evidence: reuse detection, signed preview references, overrides.

Flow for photos: preview computes the capture-time check and reuse, and signs them into a
``media_ref`` (so the client cannot alter them). Confirm requires a written reason for any
media that needs one, then stores an ``attendance_media`` row and an audit entry.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.security import _create_token, decode_access_token
from backend.app.models.entities import AttendanceMedia, AttendanceSession, AuditLog, User
from backend.app.services.media_verification import hamming, needs_override

MIN_REASON = 10
_RECENT_FOR_SIMILARITY = 5000


def override_roles() -> set[str]:
    return {role.strip().upper() for role in settings.MEDIA_OVERRIDE_ROLES.split(",") if role.strip()}


def _informative(phash: Optional[str]) -> bool:
    # Blank or nearly flat images all hash alike; they say nothing about reuse.
    return bool(phash) and 8 <= bin(int(phash, 16)).count("1") <= 56


async def find_reuse(
    db: AsyncSession, session_id: str, *, sha256: str, original_sha256: Optional[str] = None,
    phash: Optional[str] = None, exclude_job: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Earlier attendance media that is the same file or looks the same."""
    matches: dict[str, tuple[AttendanceMedia, str]] = {}
    exact = select(AttendanceMedia).where(AttendanceMedia.sha256 == sha256)
    for row in (await db.scalars(exact)).all():
        matches[row.id] = (row, "IDENTICAL_FILE")
    if original_sha256:
        same_original = select(AttendanceMedia).where(AttendanceMedia.original_sha256 == original_sha256)
        for row in (await db.scalars(same_original)).all():
            matches.setdefault(row.id, (row, "SAME_ORIGINAL"))
    if _informative(phash):
        recent = (await db.execute(
            select(AttendanceMedia.id, AttendanceMedia.perceptual_hash)
            .where(AttendanceMedia.perceptual_hash.is_not(None))
            .order_by(AttendanceMedia.created_at.desc()).limit(_RECENT_FOR_SIMILARITY)
        )).all()
        similar = [row_id for row_id, other in recent
                   if row_id not in matches and _informative(other)
                   and hamming(phash, other) <= settings.MEDIA_NEAR_DUPLICATE_BITS]
        if similar:
            for row in (await db.scalars(select(AttendanceMedia).where(AttendanceMedia.id.in_(similar)))).all():
                matches[row.id] = (row, "SIMILAR_IMAGE")
    if not matches:
        return []
    sessions = {s.id: s for s in (await db.scalars(select(AttendanceSession).where(
        AttendanceSession.id.in_({row.session_id for row, _ in matches.values()})))).all()}
    found = []
    for row, match in matches.values():
        if exclude_job and row.job_id == exclude_job:
            continue
        other = sessions.get(row.session_id)
        found.append({
            "kind": "SAME_SESSION" if row.session_id == session_id else "OTHER_SESSION",
            "match": match,
            "media_id": row.id,
            "session_id": row.session_id,
            "session": (f"{other.subject} · {other.class_name} · {other.scheduled_date.isoformat()} "
                        f"{other.start_time.strftime('%H:%M')}") if other else None,
            "used_at": row.created_at.isoformat() if row.created_at else None,
        })
    return sorted(found, key=lambda item: item["used_at"] or "")


def sign_media(claims: dict[str, Any], user_id: str, session_id: str) -> str:
    return _create_token({**claims, "sub": user_id, "session_id": session_id}, timedelta(minutes=15), "media_evidence")


def read_media_ref(token: str, user_id: str, session_id: str) -> dict[str, Any]:
    try:
        claims = decode_access_token(token)
    except HTTPException:
        raise HTTPException(400, "Photo preview expired or invalid; preview again")
    if claims.get("type") != "media_evidence" or claims.get("sub") != user_id or claims.get("session_id") != session_id:
        raise HTTPException(400, "Invalid photo evidence; preview again")
    return claims


def require_overrides(user: User, items: list[tuple[dict[str, Any], Optional[str]]]) -> None:
    """Refuse media that needs a reason when none (or a too-short one) was given."""
    missing = [claims for claims, reason in items
               if needs_override(claims["verification"], claims.get("reuse"))
               and len((reason or "").strip()) < MIN_REASON]
    if missing:
        raise HTTPException(409, {
            "code": "MEDIA_VERIFICATION_REQUIRED",
            "message": f"Explain in at least {MIN_REASON} characters why this media should be used for this session.",
            "media": [{"filename": c.get("filename"), "status": c["verification"]["status"],
                       "message": c["verification"].get("message")} for c in missing],
        })
    if any(needs_override(c["verification"], c.get("reuse")) for c, _ in items) and user.role not in override_roles():
        raise HTTPException(403, "Your role cannot use media that failed the capture-time check. Ask an administrator.")


def apply_override(db: AsyncSession, row: AttendanceMedia, user: User, reason: str) -> None:
    """Record who accepted flagged media, why, and everything they were shown, in the audit log."""
    now = datetime.now(timezone.utc)
    row.override_reason, row.override_by, row.override_at = reason.strip(), user.id, now
    verification = row.verification or {}
    db.add(AuditLog(
        user_id=user.id, action="MEDIA_OVERRIDE", entity_type="attendance_sessions", entity_id=row.session_id,
        new_values={
            "reason": row.override_reason,
            "teacher": {"id": user.id, "name": user.full_name, "staff_code": user.staff_code, "role": user.role},
            "media": {"filename": row.filename, "type": row.media_type, "sha256": row.sha256, "job_id": row.job_id},
            "status": row.verification_status,
            "session_window": verification.get("session"),
            "captured_at": verification.get("captured_at"),
            "capture_source": verification.get("capture_source"),
            "original_metadata": row.capture_metadata,
            "reuse": row.reuse,
            "server_time": now.isoformat(),
        },
    ))


def store_media(
    db: AsyncSession, *, session_id: str, user: User, claims: dict[str, Any], reason: Optional[str],
    job_id: Optional[str] = None, pending: bool = False,
) -> AttendanceMedia:
    """Add the attendance_media row. Flagged media is overridden here unless ``pending``."""
    verification, reuse = claims["verification"], claims.get("reuse") or []
    row = AttendanceMedia(
        session_id=session_id, job_id=job_id, uploaded_by=user.id,
        media_type=claims["media_type"], capture_method=claims["capture_method"],
        filename=(claims.get("filename") or "media")[:256], size_bytes=claims.get("size_bytes"),
        sha256=claims["sha256"], original_sha256=claims.get("original_sha256"),
        perceptual_hash=claims.get("phash"), capture_metadata=claims.get("metadata") or {},
        verification_status=verification["status"], verification=verification, reuse=reuse,
    )
    db.add(row)
    if needs_override(verification, reuse) and not pending:
        apply_override(db, row, user, reason or "")
    return row


def public_evidence(row: AttendanceMedia) -> dict[str, Any]:
    """What a client may see about stored media (no hashes of other sessions' files)."""
    return {
        "filename": row.filename, "capture_method": row.capture_method, "verification": row.verification,
        "reuse": row.reuse or [], "metadata": row.capture_metadata or {},
        "needs_override": needs_override(row.verification or {}, row.reuse) and row.override_at is None,
        "override_reason": row.override_reason,
    }
