"""Date-aware teaching schedule, logbook and administrative review."""

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

# FastAPI resolves these dependencies at request time.
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.security import require_roles
from backend.app.database.session import get_db
from backend.app.models.academic_records import AcademicEvent
from backend.app.models.entities import (
    AttendanceSession,
    ClassSection,
    Student,
    TeacherClassAssignment,
    TimetableEntry,
    User,
)
from backend.app.models.teaching import (
    TeachingException,
    TeachingLogbook,
    TeachingSlotOwner,
)
from backend.app.services.audit_service import record_activity
from backend.app.services.class_service import ClassService
from backend.app.services.teaching_conflicts import (
    conflict_reason,
    lock_timetable,
    overlapping,
)

router = APIRouter(prefix="/teaching", tags=["Teaching"])
faculty = Depends(require_roles("FACULTY"))
admin = Depends(require_roles("ADMIN"))
reviewer = Depends(require_roles("FACULTY", "ADMIN"))
database = Depends(get_db)


def local_now():
    return datetime.now(ZoneInfo(settings.INSTITUTION_TIMEZONE))


async def commit(db):
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "This lecture changed. Reload and try again.")


async def slots(db, class_ids=None):
    query = (
        select(TimetableEntry, ClassSection, TeachingSlotOwner.teacher_id)
        .join(ClassSection, ClassSection.id == TimetableEntry.class_id)
        .outerjoin(TeachingSlotOwner, TeachingSlotOwner.slot_id == TimetableEntry.id)
        .where(
            ClassSection.status == "ACTIVE",
            TimetableEntry.status == "ACTIVE",
            TimetableEntry.entry_type != "BREAK",
        )
        .order_by(TimetableEntry.start_time, ClassSection.name, TimetableEntry.id)
    )
    if class_ids is not None:
        query = query.where(ClassSection.id.in_(class_ids))
    return (await db.execute(query)).all()


async def eligible(db, teacher_id, class_id):
    user = await db.get(User, teacher_id)
    if (
        not user
        or user.role != "FACULTY"
        or not user.is_active
        or not await db.get(TeacherClassAssignment, (teacher_id, class_id))
    ):
        raise HTTPException(422, "Choose an active teacher assigned to this class.")


def effective(slot, section, day):
    return slot.day_of_week.lower() == day.strftime("%A").lower() and all(
        not start or start <= day
        for start in (
            ClassService._effective_date(slot.effective_from),
            ClassService._effective_date(section.effective_from),
        )
    )


async def occurrences(db, teacher_id, first, last):
    allowed = set(
        (
            await db.scalars(
                select(TeacherClassAssignment.class_id).where(
                    TeacherClassAssignment.teacher_id == teacher_id
                )
            )
        ).all()
    )
    all_slots = await slots(db, allowed)
    if not all_slots:
        return []
    slot_ids = [s.id for s, _, _ in all_slots]
    exceptions = {
        (e.slot_id, e.day): e
        for e in (
            await db.scalars(
                select(TeachingException).where(
                    TeachingException.slot_id.in_(slot_ids),
                    TeachingException.day.between(first, last),
                )
            )
        ).all()
    }
    sessions = {
        (s.timetable_entry_id, s.scheduled_date): s
        for s in (
            await db.scalars(
                select(AttendanceSession)
                .where(
                    AttendanceSession.timetable_entry_id.in_(slot_ids),
                    AttendanceSession.scheduled_date.between(first, last),
                )
                .order_by(AttendanceSession.created_at)
            )
        ).all()
    }
    logs = {
        (l.slot_id, l.day): l
        for l in (
            await db.scalars(
                select(TeachingLogbook).where(
                    TeachingLogbook.teacher_id == teacher_id,
                    TeachingLogbook.day.between(first, last),
                )
            )
        ).all()
    }
    now = local_now()
    rows = []
    holidays = (
        await db.scalars(
            select(AcademicEvent).where(
                AcademicEvent.category == "Holiday",
                AcademicEvent.status == "PUBLISHED",
                AcademicEvent.start_date <= last,
                AcademicEvent.end_date >= first,
            )
        )
    ).all()
    for offset in range((last - first).days + 1):
        day = first + timedelta(days=offset)
        todays = [(s, c, owner) for s, c, owner in all_slots if effective(s, c, day)]
        starts = defaultdict(set)
        for s, c, _ in todays:
            starts[c.id].add(s.start_time.zfill(5))
        for s, c, owner in todays:
            change = exceptions.get((s.id, day))
            assigned = (
                change.teacher_id if change and change.kind == "SUBSTITUTE" else owner
            )
            if assigned != teacher_id or c.id not in allowed:
                continue
            session, log = sessions.get((s.id, day)), logs.get((s.id, day))
            at = now.strftime("%H:%M")
            holiday = next(
                (
                    e.title
                    for e in holidays
                    if e.start_date <= day <= e.end_date
                    and "FACULTY" in e.roles
                    and (not e.class_ids or c.id in e.class_ids)
                    and (not e.division or e.division == c.section)
                    and (
                        not e.start_time
                        or day != e.start_date
                        or e.start_time.strftime("%H:%M") < s.end_time.zfill(5)
                    )
                    and (
                        not e.end_time
                        or day != e.end_date
                        or e.end_time.strftime("%H:%M") > s.start_time.zfill(5)
                    )
                ),
                None,
            )
            if holiday:
                status = "HOLIDAY"
            elif (change and change.kind == "CANCEL") or (
                session and session.status == "CANCELLED"
            ):
                status = "CANCELLED"
            elif (log and log.completed) or (session and session.status == "COMPLETED"):
                status = "COMPLETED"
            elif day < now.date() or (day == now.date() and at >= s.end_time.zfill(5)):
                status = "ENDED"
            elif day == now.date() and at >= s.start_time.zfill(5):
                status = "CURRENT"
            else:
                status = "UPCOMING"
            rows.append(
                {
                    "slot_id": s.id,
                    "day": day,
                    "class_id": c.id,
                    "class_name": c.name,
                    "division": c.section,
                    "subject": s.label,
                    "subject_id": s.subject_id,
                    "period": sorted(starts[c.id]).index(s.start_time.zfill(5)) + 1,
                    "room": s.room,
                    "start": s.start_time,
                    "end": s.end_time,
                    "status": status,
                    "attendance": session.status if session else "NOT_STARTED",
                    "session_id": session.id if session else None,
                    "log_status": log.status if log else "MISSING",
                    "substitute": bool(change and change.kind == "SUBSTITUTE"),
                    "reason": holiday or (change.reason if change else ""),
                }
            )
    return rows


def log_row(entry):
    return {
        column.name: getattr(entry, column.name)
        for column in TeachingLogbook.__table__.columns
    }


@router.get("/schedule")
async def schedule(
    start: date | None = None,
    days: int = Query(1, ge=1, le=31),
    db: AsyncSession = database,
    user: User = faculty,
):
    first = start or local_now().date()
    return {
        "today": local_now().date(),
        "timezone": settings.INSTITUTION_TIMEZONE,
        "lectures": await occurrences(
            db, user.id, first, first + timedelta(days=days - 1)
        ),
    }


@router.get("/dashboard")
async def dashboard(db: AsyncSession = database, user: User = faculty):
    today = local_now().date()
    week = await occurrences(db, user.id, today - timedelta(days=6), today)
    lectures = [r for r in week if r["day"] == today]
    active = [r for r in lectures if r["status"] not in ("HOLIDAY", "CANCELLED")]
    logs = (
        await db.scalars(
            select(TeachingLogbook)
            .where(
                TeachingLogbook.teacher_id == user.id,
                TeachingLogbook.day.between(today - timedelta(days=6), today),
            )
            .order_by(TeachingLogbook.day.desc(), TeachingLogbook.period)
        )
    ).all()
    return {
        "today": today,
        "timezone": settings.INSTITUTION_TIMEZONE,
        "lectures": lectures,
        "recent": [log_row(l) for l in logs],
        "total": len(active),
        "completed": sum(r["status"] == "COMPLETED" for r in active),
        "pending_attendance": sum(r["attendance"] != "COMPLETED" for r in active),
        "pending_logbook": sum(
            r["status"] not in ("HOLIDAY", "CANCELLED", "UPCOMING")
            and r["log_status"] not in ("SUBMITTED", "APPROVED")
            for r in week
        ),
        "next": next((r for r in lectures if r["status"] == "UPCOMING"), None),
    }


@router.get("/roster/{slot_id}")
async def roster(
    slot_id: str,
    day: date,
    db: AsyncSession = database,
    user: User = faculty,
):
    lecture = next(
        (
            r
            for r in await occurrences(db, user.id, day, day)
            if r["slot_id"] == slot_id
        ),
        None,
    )
    if not lecture:
        raise HTTPException(403, "Lecture is outside your assignment.")
    section = await db.get(ClassSection, lecture["class_id"])
    query = select(
        Student.id, Student.roll_number, Student.first_name, Student.last_name
    ).where(
        Student.status == "ACTIVE",
        Student.class_name == section.name,
        Student.section == section.section,
        Student.department == section.department,
    )
    slot = await db.get(TimetableEntry, slot_id)
    if slot.batch_id:
        query = query.where(Student.batch_id == slot.batch_id)
    return [
        dict(row)
        for row in (await db.execute(query.order_by(Student.roll_number))).mappings()
    ]


@router.get("/logbook")
async def logbook(
    start: date | None = None,
    end: date | None = None,
    subject: str = "",
    class_name: str = "",
    division: str = "",
    offset: int = Query(0, ge=0),
    limit: int = Query(51, ge=1, le=101),
    db: AsyncSession = database,
    user: User = reviewer,
):
    if start and end and start > end:
        raise HTTPException(422, "End date precedes start date.")
    q = select(TeachingLogbook, User.full_name).join(
        User, User.id == TeachingLogbook.teacher_id
    )
    if user.role == "FACULTY":
        q = q.where(TeachingLogbook.teacher_id == user.id)
    else:
        q = q.where(TeachingLogbook.status != "DRAFT")
    if start:
        q = q.where(TeachingLogbook.day >= start)
    if end:
        q = q.where(TeachingLogbook.day <= end)
    for column, value in [
        (TeachingLogbook.subject, subject),
        (TeachingLogbook.class_name, class_name),
        (TeachingLogbook.division, division),
    ]:
        if value:
            q = q.where(column.ilike("%" + value + "%"))
    return [
        {**log_row(entry), "teacher_name": teacher_name}
        for entry, teacher_name in (
            await db.execute(
                q.order_by(
                    TeachingLogbook.day.desc(),
                    TeachingLogbook.period,
                    TeachingLogbook.id,
                )
                .offset(offset)
                .limit(limit)
            )
        ).all()
    ]


class LogInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    chapter: str = Field("", max_length=200)
    topic: str = Field("", max_length=2000)
    objectives: str = Field("", max_length=2000)
    method: str = Field("", max_length=1000)
    homework: str = Field("", max_length=2000)
    remarks: str = Field("", max_length=2000)
    completed: bool = False
    submit: bool = False
    revision: int = Field(0, ge=0)


@router.put("/logbook/{slot_id}/{day}")
async def save(
    slot_id: str,
    day: date,
    body: LogInput,
    db: AsyncSession = database,
    user: User = faculty,
):
    lecture = next(
        (
            r
            for r in await occurrences(db, user.id, day, day)
            if r["slot_id"] == slot_id
        ),
        None,
    )
    if not lecture:
        raise HTTPException(403, "Lecture is outside your assignment.")
    if lecture["status"] in ("CANCELLED", "HOLIDAY", "UPCOMING"):
        raise HTTPException(409, "This lecture is not available for logging yet.")
    if body.submit and (not body.topic or not body.chapter):
        raise HTTPException(422, "Enter the chapter and topic before submitting.")
    fields = body.model_dump(exclude={"submit", "revision"})
    fields["status"] = "SUBMITTED" if body.submit else "DRAFT"
    record = await db.scalar(
        select(TeachingLogbook).where(
            TeachingLogbook.slot_id == slot_id, TeachingLogbook.day == day
        )
    )
    if record:
        if record.teacher_id != user.id or record.status not in ("DRAFT", "RETURNED"):
            raise HTTPException(409, "This entry is locked.")
        res = await db.execute(
            update(TeachingLogbook)
            .where(
                TeachingLogbook.id == record.id,
                TeachingLogbook.revision == body.revision,
                TeachingLogbook.status.in_(["DRAFT", "RETURNED"]),
            )
            .values(**fields, revision=TeachingLogbook.revision + 1)
        )
        if res.rowcount != 1:
            raise HTTPException(409, "This entry changed. Reload before editing.")
    else:
        if body.revision:
            raise HTTPException(409, "Reload the lecture before editing.")
        record = TeachingLogbook(
            slot_id=slot_id,
            teacher_id=user.id,
            day=day,
            **{k: lecture[k] for k in ("class_name", "division", "subject", "period")},
            **fields,
        )
        db.add(record)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(409, "This lecture already has an entry.")
    record_activity(
        db,
        user,
        "SUBMIT_LOGBOOK" if body.submit else "SAVE_LOGBOOK",
        "TeachingLogbook",
        record.id,
        metadata={"revision": body.revision + 1},
    )
    await commit(db)
    await db.refresh(record)
    return log_row(record)


class Review(BaseModel):
    decision: Literal["APPROVED", "RETURNED"]
    note: str = Field("", max_length=1000)
    revision: int = Field(ge=1)


@router.post("/review/{entry_id}")
async def review(
    entry_id: str,
    body: Review,
    db: AsyncSession = database,
    user: User = admin,
):
    if body.decision == "RETURNED" and not body.note.strip():
        raise HTTPException(422, "Give the teacher a reason for returning the entry.")
    res = await db.execute(
        update(TeachingLogbook)
        .where(
            TeachingLogbook.id == entry_id,
            TeachingLogbook.status == "SUBMITTED",
            TeachingLogbook.revision == body.revision,
        )
        .values(
            status=body.decision,
            review_note=body.note.strip(),
            revision=TeachingLogbook.revision + 1,
        )
    )
    if res.rowcount != 1:
        raise HTTPException(409, "This entry is no longer awaiting this review.")
    record_activity(
        db,
        user,
        "REVIEW_LOGBOOK",
        "TeachingLogbook",
        entry_id,
        metadata={"decision": body.decision},
    )
    await commit(db)
    return {"status": body.decision}


@router.get("/management")
async def management(db: AsyncSession = database, user: User = admin):
    assignments = (
        await db.execute(
            select(TeacherClassAssignment.class_id, User.id, User.full_name)
            .join(User, User.id == TeacherClassAssignment.teacher_id)
            .where(User.is_active.is_(True), User.role == "FACULTY")
        )
    ).all()
    entries = await slots(db)
    conflicts = []
    for index, (s, c, t) in enumerate(entries):
        for other, other_class, other_teacher in entries[index + 1 :]:
            reason = conflict_reason(s, other, t, other_teacher)
            if reason:
                conflicts.append(
                    f"{s.day_of_week} {s.start_time} · {c.name} {s.label} / {other_class.name} {other.label}: {reason}"
                )
    return {
        "conflicts": conflicts,
        "slots": [
            {
                "id": s.id,
                "class_id": c.id,
                "label": f"{c.name} · {s.day_of_week} {s.start_time} · {s.label}",
                "teacher_id": t,
            }
            for s, c, t in entries
        ],
        "teachers": [{"class_id": c, "id": i, "name": n} for c, i, n in assignments],
    }


class Assignment(BaseModel):
    teacher_id: str


class Change(BaseModel):
    kind: Literal["CANCEL", "SUBSTITUTE", "RESTORE"]
    teacher_id: str | None = None
    reason: str = Field("", max_length=300)


@router.put("/owner/{slot_id}")
async def assign(
    slot_id: str,
    body: Assignment,
    db: AsyncSession = database,
    user: User = admin,
):
    await lock_timetable(db)
    slot = await db.get(TimetableEntry, slot_id)
    if not slot:
        raise HTTPException(404, "Unknown timetable slot.")
    await eligible(db, body.teacher_id, slot.class_id)
    all_slots = await slots(db)
    if any(
        t == body.teacher_id
        and s.id != slot_id
        and s.day_of_week == slot.day_of_week
        and overlapping(s, slot)
        for s, _, t in all_slots
    ):
        raise HTTPException(409, "Teacher has an overlapping weekly lecture.")
    owner = await db.get(TeachingSlotOwner, slot_id)
    previous_owner = owner.teacher_id if owner else ""
    if owner:
        owner.teacher_id = body.teacher_id
    else:
        db.add(TeachingSlotOwner(slot_id=slot_id, teacher_id=body.teacher_id))
    record_activity(
        db,
        user,
        "ASSIGN_TEACHING_SLOT",
        "TimetableEntry",
        slot_id,
        metadata={"previous_teacher": previous_owner, "teacher": body.teacher_id},
    )
    await commit(db)
    return {"saved": True}


@router.put("/exception/{slot_id}/{day}")
async def change(
    slot_id: str,
    day: date,
    body: Change,
    db: AsyncSession = database,
    user: User = admin,
):
    await lock_timetable(db)
    slot = await db.get(TimetableEntry, slot_id)
    if not slot or not effective(slot, await db.get(ClassSection, slot.class_id), day):
        raise HTTPException(422, "Choose the date of an existing lecture.")
    if await db.scalar(
        select(TeachingLogbook.id).where(
            TeachingLogbook.slot_id == slot_id, TeachingLogbook.day == day
        )
    ):
        raise HTTPException(409, "This lecture has a logbook entry.")
    if body.kind == "SUBSTITUTE":
        if not body.teacher_id:
            raise HTTPException(422, "Choose a substitute.")
        await eligible(db, body.teacher_id, slot.class_id)
        if any(
            r["slot_id"] != slot_id
            and r["status"] not in ("CANCELLED", "HOLIDAY")
            and r["start"].zfill(5) < slot.end_time.zfill(5)
            and slot.start_time.zfill(5) < r["end"].zfill(5)
            for r in await occurrences(db, body.teacher_id, day, day)
        ):
            raise HTTPException(409, "Substitute has an overlapping lecture.")
    existing = await db.get(TeachingException, (slot_id, day))
    if body.kind == "RESTORE":
        if existing:
            await db.delete(existing)
    else:
        if not body.reason.strip():
            raise HTTPException(422, "Enter a reason for this change.")
        if not existing:
            existing = TeachingException(slot_id=slot_id, day=day)
            db.add(existing)
        existing.kind = body.kind
        existing.teacher_id = body.teacher_id if body.kind == "SUBSTITUTE" else None
        existing.reason = body.reason.strip()
    record_activity(
        db,
        user,
        "CHANGE_TEACHING_LECTURE",
        "TimetableEntry",
        slot_id,
        metadata={
            "day": day.isoformat(),
            "kind": body.kind,
            "substitute": body.teacher_id or "",
        },
    )
    await commit(db)
    return {"saved": True}
