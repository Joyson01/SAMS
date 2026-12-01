"""Faculty assignment, date-specific schedule changes and teaching records."""

from datetime import date

from sqlalchemy import Date, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database.base import Base
from backend.app.models.entities import GUID, generate_uuid


class TeachingSlotOwner(Base):
    __tablename__ = "teaching_slot_owners"
    slot_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("timetable_entries.id", ondelete="CASCADE"), primary_key=True
    )
    teacher_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("users.id", ondelete="CASCADE"), index=True
    )


class TeachingException(Base):
    __tablename__ = "teaching_exceptions"
    slot_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("timetable_entries.id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    teacher_id: Mapped[str | None] = mapped_column(
        GUID, ForeignKey("users.id", ondelete="RESTRICT")
    )
    reason: Mapped[str] = mapped_column(String(300))


class TeachingLogbook(Base):
    __tablename__ = "teaching_logbook"
    __table_args__ = (
        UniqueConstraint("slot_id", "day", name="uq_teaching_lecture_log"),
    )
    id: Mapped[str] = mapped_column(GUID, primary_key=True, default=generate_uuid)
    slot_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("timetable_entries.id", ondelete="RESTRICT"), index=True
    )
    day: Mapped[date] = mapped_column(Date, index=True)
    teacher_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    class_name: Mapped[str] = mapped_column(String(64))
    division: Mapped[str] = mapped_column(String(16))
    subject: Mapped[str] = mapped_column(String(128))
    period: Mapped[int] = mapped_column(Integer)
    chapter: Mapped[str] = mapped_column(String(200))
    topic: Mapped[str] = mapped_column(Text)
    objectives: Mapped[str] = mapped_column(Text)
    method: Mapped[str] = mapped_column(Text)
    homework: Mapped[str] = mapped_column(Text)
    remarks: Mapped[str] = mapped_column(Text)
    completed: Mapped[bool]
    status: Mapped[str] = mapped_column(String(16), index=True)
    review_note: Mapped[str] = mapped_column(String(1000), default="")
    revision: Mapped[int] = mapped_column(Integer, default=1)
