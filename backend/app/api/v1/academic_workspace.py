"""Role-scoped academic home and staff directory."""

from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.api.v1.classroom import visible_classes
from backend.app.api.v1.student_portal import student_timetable
from backend.app.core.config import settings
from backend.app.core.security import require_roles, get_current_user
from backend.app.database.session import get_db
from backend.app.api.v1.academic_events import events
from backend.app.models.teaching import TeachingException
from backend.app.models.entities import TimetableEntry
from backend.app.services.class_service import ClassService
from backend.app.models.classroom import ClassroomPost
from backend.app.models.entities import (
    AttendanceRecord,
    AttendanceSession,
    ClassSection,
    FaceProfile,
    Student,
    Subject,
    TeacherClassAssignment,
    User,
    UserStudentLink,
)
from backend.app.services.audit_service import record_activity
from backend.app.services.attendance_session_kind import attendance_session_kind

router = APIRouter(prefix="/academic-workspace", tags=["Academic workspace"])


@router.get("/institution")
async def institution(user: User = Depends(get_current_user)):
    return {"timezone": settings.INSTITUTION_TIMEZONE}


@router.get("/overview")
async def overview(
    user: User = Depends(require_roles("STUDENT")), db: AsyncSession = Depends(get_db)
):
    today = datetime.now(ZoneInfo(settings.INSTITUTION_TIMEZONE)).date()
    student = await db.scalar(
        select(Student).join(UserStudentLink).where(UserStudentLink.user_id == user.id)
    )
    if student is None:
        return {"linked": False, "name": user.full_name, "date": today}
    if student.status != "ACTIVE":
        raise HTTPException(403, "An active student record is required.")
    subject_name = func.coalesce(Subject.name, AttendanceSession.subject)
    grouping = (subject_name, AttendanceRecord.status, AttendanceSession.room, TimetableEntry.room, TimetableEntry.entry_type)
    counts = await db.execute(
        select(*grouping, func.count())
        .select_from(AttendanceRecord)
        .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
        .outerjoin(Subject, Subject.id == AttendanceSession.subject_id)
        .outerjoin(TimetableEntry, TimetableEntry.id == AttendanceSession.timetable_entry_id)
        .where(AttendanceRecord.student_id == student.id)
        .group_by(*grouping)
        .order_by(subject_name)
    )
    subjects = defaultdict(lambda: {"attended": 0, "recorded": 0})
    for subject, status, room, timetable_room, timetable_type, count in counts:
        key = (subject, attendance_session_kind(room, timetable_room, timetable_type))
        subjects[key]["recorded"] += count
        if status in {"PRESENT", "MANUAL_PRESENT", "LATE"}:
            subjects[key]["attended"] += count
    try:
        timetable = await student_timetable(db, user)
        entries = [
            dict(row)
            for row in timetable["entries"]
            if row["day_of_week"] == today.strftime("%A")
        ]
        if entries:
            ids = [entry["id"] for entry in entries]
            slot_dates = (
                await db.execute(
                    select(
                        TimetableEntry.id,
                        TimetableEntry.effective_from,
                        ClassSection.effective_from,
                    )
                    .join(ClassSection, ClassSection.id == TimetableEntry.class_id)
                    .where(TimetableEntry.id.in_(ids))
                )
            ).all()
            future = {
                slot_id
                for slot_id, slot_date, class_date in slot_dates
                if any(
                    value and value > today
                    for value in map(
                        ClassService._effective_date, (slot_date, class_date)
                    )
                )
            }
            cancelled = set(
                await db.scalars(
                    select(TeachingException.slot_id).where(
                        TeachingException.slot_id.in_(ids),
                        TeachingException.day == today,
                        TeachingException.kind == "CANCEL",
                    )
                )
            )
            cancelled.update(
                await db.scalars(
                    select(AttendanceSession.timetable_entry_id).where(
                        AttendanceSession.timetable_entry_id.in_(ids),
                        AttendanceSession.scheduled_date == today,
                        AttendanceSession.status == "CANCELLED",
                    )
                )
            )
            holidays = [
                event
                for event in await events(today, today, db, user)
                if event["category"] == "Holiday" and event["status"] == "PUBLISHED"
            ]
            entries = [entry for entry in entries if entry["id"] not in future]
            for entry in entries:
                holiday = next(
                    (
                        event
                        for event in holidays
                        if (
                            not event["start_time"]
                            or event["start_date"] != today
                            or event["start_time"].strftime("%H:%M")
                            < entry["end_time"].zfill(5)
                        )
                        and (
                            not event["end_time"]
                            or event["end_date"] != today
                            or event["end_time"].strftime("%H:%M")
                            > entry["start_time"].zfill(5)
                        )
                    ),
                    None,
                )
                entry["status"] = (
                    "Holiday"
                    if holiday
                    else "Cancelled"
                    if entry["id"] in cancelled
                    else None
                )
        schedule_error = None
    except HTTPException as exc:
        if exc.status_code != 409:
            raise
        entries, schedule_error = [], exc.detail
    announcements = (
        (
            await db.execute(
                select(ClassroomPost.id, ClassroomPost.title, ClassroomPost.created_at)
                .where(
                    ClassroomPost.class_id.in_(visible_classes(user)),
                    ClassroomPost.kind == "announcement",
                )
                .order_by(ClassroomPost.created_at.desc(), ClassroomPost.id)
                .limit(4)
            )
        )
        .mappings()
        .all()
    )
    poses = set(
        await db.scalars(
            select(FaceProfile.pose_type).where(FaceProfile.student_id == student.id)
        )
    )
    required = {
        p.strip() for p in settings.ENROLLMENT_REQUIRED_POSES.split(",") if p.strip()
    }
    return {
        "linked": True,
        "name": f"{student.first_name} {student.last_name}",
        "avatar_url": student.avatar_url,
        "class_name": student.class_name,
        "division": student.section,
        "roll_number": student.roll_number,
        "date": today,
        "schedule": entries,
        "schedule_error": schedule_error,
        "subjects": [
            {"name": name, "session_type": kind, **totals}
            for (name, kind), totals in sorted(subjects.items())
        ],
        "announcements": announcements,
        "face_complete": bool(required) and required <= poses,
        "face_legacy": student.enrollment_status == "LEGACY_ENROLLED",
    }


@router.get("/teachers")
async def teachers(
    user: User = Depends(require_roles("FACULTY", "ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    query = select(
        User.id, User.full_name, User.email, User.department, User.is_active
    ).where(User.role == "FACULTY")
    if user.role == "FACULTY":
        query = query.where(User.id == user.id)
    return (await db.execute(query.order_by(User.full_name, User.id))).mappings().all()


class StaffEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    full_name: str = Field(min_length=2, max_length=128)
    department: str = Field(min_length=1, max_length=64)


@router.put("/teachers/{teacher_id}")
async def edit_teacher(
    teacher_id: UUID,
    payload: StaffEdit,
    user: User = Depends(require_roles("ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    teacher = await db.get(User, str(teacher_id))
    if teacher is None or teacher.role != "FACULTY":
        raise HTTPException(404, "Teacher profile was not found.")
    teacher.full_name, teacher.department = payload.full_name, payload.department
    record_activity(db, user, "UPDATE_TEACHER_PROFILE", "User", teacher.id)
    await db.commit()
    return {"id": teacher.id}


@router.get("/my-classes")
async def my_classes(
    user: User = Depends(require_roles("FACULTY")), db: AsyncSession = Depends(get_db)
):
    return (
        (
            await db.execute(
                select(
                    ClassSection.id,
                    ClassSection.name,
                    ClassSection.section,
                    ClassSection.department,
                    ClassSection.academic_year,
                )
                .join(TeacherClassAssignment)
                .where(
                    TeacherClassAssignment.teacher_id == user.id,
                    ClassSection.status == "ACTIVE",
                )
                .order_by(ClassSection.name, ClassSection.section)
            )
        )
        .mappings()
        .all()
    )
