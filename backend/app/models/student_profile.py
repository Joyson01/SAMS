from datetime import date, datetime
from sqlalchemy import Date, DateTime, ForeignKey, String, LargeBinary
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database.base import Base
from backend.app.models.entities import GUID


class StudentProfileExtension(Base):
    __tablename__ = "student_profile_extensions"

    student_id: Mapped[str] = mapped_column(GUID, ForeignKey("students.id", ondelete="CASCADE"), primary_key=True)
    profile_picture: Mapped[bytes | None] = mapped_column(LargeBinary)
    alternate_email: Mapped[str | None] = mapped_column(String(255))
    gender: Mapped[str | None] = mapped_column(String(64))
    birth_date: Mapped[date | None] = mapped_column(Date)
    residence_address: Mapped[str | None] = mapped_column(String(500))
    admission_number: Mapped[str | None] = mapped_column(String(64))
    prn: Mapped[str | None] = mapped_column(String(64))
    joined_on: Mapped[date | None] = mapped_column(Date)
    biometric_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    biometric_consent_by: Mapped[str | None] = mapped_column(GUID, ForeignKey("users.id", ondelete="SET NULL"))
