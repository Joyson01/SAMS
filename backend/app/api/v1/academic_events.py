from datetime import date, time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict, model_validator
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.security import require_roles
from backend.app.core.teacher_access import assigned_classes
from backend.app.database.session import get_db
from backend.app.models.academic_records import AcademicEvent
from backend.app.models.entities import (
    AuditLog,
    ClassSection,
    Student,
    User,
    UserStudentLink,
    utc_now,
)

router = APIRouter(prefix="/academic-events", tags=["Academic events"])
viewer = require_roles("ADMIN", "FACULTY", "STUDENT")
admin = require_roles("ADMIN")
Category = Literal[
    "Class test",
    "Examination",
    "Holiday",
    "Assignment",
    "Parent-teacher meeting",
    "School activity",
    "Sports event",
    "Academic deadline",
    "General announcement",
]


class EventInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=8000)
    category: Category
    start_date: date
    end_date: date
    start_time: time | None = None
    end_time: time | None = None
    location: str = Field(default="", max_length=160)
    class_ids: list[str] = Field(default_factory=list, max_length=200)
    division: str = Field(default="", max_length=16)
    roles: list[Literal["STUDENT", "FACULTY"]] = Field(min_length=1, max_length=2)
    priority: Literal["Normal", "High"] = "Normal"
    status: Literal["DRAFT", "PUBLISHED", "CANCELLED"] = "DRAFT"

    @model_validator(mode="after")
    def validate_window(self):
        if any(
            v is not None and v.tzinfo is not None
            for v in (self.start_time, self.end_time)
        ):
            raise ValueError("Enter local event times without a timezone offset.")
        if self.end_date < self.start_date or (
            self.start_date == self.end_date
            and self.start_time
            and self.end_time
            and self.end_time < self.start_time
        ):
            raise ValueError("Choose an end after the start.")
        return self


async def audience_classes(db, user):
    if user.role == "FACULTY":
        query = select(ClassSection.id, ClassSection.section).where(
            ClassSection.id.in_(assigned_classes(user.id))
        )
    else:
        query = (
            select(ClassSection.id, ClassSection.section)
            .join(
                Student,
                (ClassSection.name == Student.class_name)
                & (ClassSection.department == Student.department)
                & (ClassSection.section == Student.section),
            )
            .join(UserStudentLink, UserStudentLink.student_id == Student.id)
            .where(UserStudentLink.user_id == user.id, Student.status == "ACTIVE")
        )
    return (await db.execute(query)).all()


def event_data(event, for_admin):
    result = {
        name: getattr(event, name)
        for name in EventInput.model_fields
        if for_admin or name not in {"roles", "division", "class_ids"}
    }
    return {
        **result,
        "id": event.id,
        "version": event.version,
        "updated_at": event.updated_at,
    }


@router.get("")
async def events(
    start: date | None = None,
    end: date | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(viewer),
):
    if start and end and start > end:
        raise HTTPException(422, "Choose an end date on or after the start.")
    query = select(AcademicEvent)
    if start:
        query = query.where(AcademicEvent.end_date >= start)
    if end:
        query = query.where(AcademicEvent.start_date <= end)
    if user.role != "ADMIN":
        query = query.where(
            AcademicEvent.published_at.is_not(None), AcademicEvent.status != "DRAFT"
        )
    entries = (
        await db.scalars(
            query.order_by(
                AcademicEvent.start_date, AcademicEvent.start_time, AcademicEvent.title
            )
        )
    ).all()
    if user.role == "ADMIN":
        return [event_data(event, True) for event in entries]
    classes = await audience_classes(db, user)
    return [
        event_data(event, False)
        for event in entries
        if user.role in event.roles
        and (
            (not event.class_ids and not event.division)
            or any(
                (not event.class_ids or class_id in event.class_ids)
                and (not event.division or division == event.division)
                for class_id, division in classes
            )
        )
    ]


async def check_targets(db, ids):
    if ids and set(ids) != set(
        (
            await db.scalars(select(ClassSection.id).where(ClassSection.id.in_(ids)))
        ).all()
    ):
        raise HTTPException(422, "One or more classes are unavailable.")


@router.post("", status_code=201)
async def create_event(
    payload: EventInput, db: AsyncSession = Depends(get_db), user: User = Depends(admin)
):
    await check_targets(db, payload.class_ids)
    event = AcademicEvent(
        **payload.model_dump(),
        published_at=utc_now() if payload.status == "PUBLISHED" else None,
    )
    db.add(event)
    await db.flush()
    db.add(
        AuditLog(
            user_id=user.id,
            action="CREATE_EVENT",
            entity_type="AcademicEvent",
            entity_id=event.id,
        )
    )
    await db.commit()
    return event_data(event, True)


@router.put("/{event_id}")
async def edit_event(
    event_id: str,
    version: int,
    payload: EventInput,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(admin),
):
    await check_targets(db, payload.class_ids)
    event = await db.get(AcademicEvent, event_id)
    if not event:
        raise HTTPException(404, "Event unavailable.")
    values = payload.model_dump()
    if payload.status == "PUBLISHED" and not event.published_at:
        values["published_at"] = utc_now()
    result = await db.execute(
        update(AcademicEvent)
        .where(AcademicEvent.id == event_id, AcademicEvent.version == version)
        .values(**values, version=version + 1)
    )
    if not result.rowcount:
        raise HTTPException(409, "This event changed. Refresh before saving.")
    db.add(
        AuditLog(
            user_id=user.id,
            action="UPDATE_EVENT",
            entity_type="AcademicEvent",
            entity_id=event_id,
            new_values={"status": payload.status},
        )
    )
    await db.commit()
    await db.refresh(event)
    return event_data(event, True)
