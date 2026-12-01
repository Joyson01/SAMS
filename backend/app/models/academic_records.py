from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    Time,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database.base import Base
from backend.app.models.entities import GUID, JSON_TYPE, generate_uuid, utc_now


class AcademicEvent(Base):
    __tablename__ = "academic_events"

    id: Mapped[str] = mapped_column(GUID, primary_key=True, default=generate_uuid)
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(40))
    start_date: Mapped[date] = mapped_column(Date, index=True)
    end_date: Mapped[date] = mapped_column(Date, index=True)
    start_time: Mapped[time | None] = mapped_column(Time)
    end_time: Mapped[time | None] = mapped_column(Time)
    location: Mapped[str] = mapped_column(String(160))
    class_ids: Mapped[list] = mapped_column(JSON_TYPE)
    division: Mapped[str] = mapped_column(String(16))
    roles: Mapped[list] = mapped_column(JSON_TYPE)
    priority: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(16), index=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )


class Assessment(Base):
    __tablename__ = "academic_assessments"
    __table_args__ = (
        UniqueConstraint(
            "class_id",
            "subject_id",
            "academic_year",
            "kind",
            "title",
            name="uq_assessment_offering",
        ),
        CheckConstraint("maximum > 0 AND weight > 0", name="valid_assessment_scale"),
    )
    id: Mapped[str] = mapped_column(GUID, primary_key=True, default=generate_uuid)
    class_id: Mapped[str] = mapped_column(GUID, ForeignKey("classes.id"), index=True)
    subject_id: Mapped[str] = mapped_column(GUID, ForeignKey("subjects.id"), index=True)
    owner_id: Mapped[str] = mapped_column(GUID, ForeignKey("users.id"))
    academic_year: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(128))
    kind: Mapped[str] = mapped_column(String(40))
    maximum: Mapped[Decimal] = mapped_column(Numeric(9, 2))
    weight: Mapped[Decimal] = mapped_column(Numeric(9, 2))
    status: Mapped[str] = mapped_column(String(16), default="DRAFT", index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AcademicMark(Base):
    __tablename__ = "academic_marks"
    __table_args__ = (
        CheckConstraint(
            "(status = 'SCORED' AND score IS NOT NULL AND score >= 0) OR "
            "(status IN ('ABSENT', 'EXEMPT', 'UNENTERED') AND score IS NULL)",
            name="valid_academic_mark",
        ),
    )
    assessment_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("academic_assessments.id"), primary_key=True
    )
    student_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("students.id"), primary_key=True, index=True
    )
    status: Mapped[str] = mapped_column(String(16))
    score: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    grade: Mapped[str] = mapped_column(String(20), default="")
    remarks: Mapped[str] = mapped_column(String(500), default="")


class MarkHistory(Base):
    __tablename__ = "academic_mark_history"
    id: Mapped[str] = mapped_column(GUID, primary_key=True, default=generate_uuid)
    assessment_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("academic_assessments.id"), index=True
    )
    student_id: Mapped[str | None] = mapped_column(GUID, ForeignKey("students.id"))
    actor_id: Mapped[str] = mapped_column(GUID, ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(32))
    before: Mapped[dict | None] = mapped_column(JSON_TYPE)
    after: Mapped[dict | None] = mapped_column(JSON_TYPE)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
