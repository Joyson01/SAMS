from fastapi import HTTPException
from sqlalchemy import false, select, text, update

from backend.app.models.entities import TimetableEntry
from backend.app.models.teaching import TeachingSlotOwner


def overlapping(a, b):
    return a.start_time.zfill(5) < b.end_time.zfill(5) and b.start_time.zfill(
        5
    ) < a.end_time.zfill(5)


def conflict_reason(a, b, teacher_a=None, teacher_b=None):
    if a.id == b.id or a.day_of_week != b.day_of_week or not overlapping(a, b):
        return None
    if a.room and b.room and a.room.strip().casefold() == b.room.strip().casefold():
        return "Classroom is occupied during this lecture."
    if teacher_a and teacher_a == teacher_b:
        return "Teacher has an overlapping lecture."
    batch_a = (a.batch or "").strip().upper()
    batch_b = (b.batch or "").strip().upper()
    separate_batches = (
        a.batch_id != b.batch_id
        if a.batch_id and b.batch_id
        else (
            batch_a not in ("", "ALL")
            and batch_b not in ("", "ALL")
            and batch_a != batch_b
        )
    )
    if a.class_id == b.class_id and not separate_batches:
        return "Class has an overlapping lecture."
    return None


async def lock_timetable(db):
    """Serialize the overlap check and its write across concurrent administrators."""
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(73194022)"))
    elif db.get_bind().dialect.name == "sqlite":
        # Acquire the SQLite writer lock without changing a record.
        await db.execute(
            update(TeachingSlotOwner)
            .where(false())
            .values(teacher_id=TeachingSlotOwner.teacher_id)
        )


async def validate_slot_conflicts(db, entry):
    await lock_timetable(db)
    if entry.status != "ACTIVE" or entry.entry_type == "BREAK":
        return
    query = (
        select(TimetableEntry, TeachingSlotOwner.teacher_id)
        .outerjoin(TeachingSlotOwner, TeachingSlotOwner.slot_id == TimetableEntry.id)
        .where(
            TimetableEntry.day_of_week == entry.day_of_week,
            TimetableEntry.status == "ACTIVE",
            TimetableEntry.entry_type != "BREAK",
        )
    )
    owner = await db.get(TeachingSlotOwner, entry.id) if entry.id else None
    for other, teacher in (await db.execute(query)).all():
        reason = conflict_reason(
            entry, other, owner.teacher_id if owner else None, teacher
        )
        if reason:
            raise HTTPException(409, reason)
