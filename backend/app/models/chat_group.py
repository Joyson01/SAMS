from datetime import datetime
from sqlalchemy import ForeignKey, Index, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from backend.app.database.base import Base
from backend.app.models.entities import GUID, generate_uuid, utc_now


class Group(Base):
    __tablename__ = "chat_groups"
    id: Mapped[str] = mapped_column(GUID, primary_key=True, default=generate_uuid)
    class_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("classes.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(String(20))
    restricted: Mapped[bool]
    invite: Mapped[str] = mapped_column(String(64), unique=True)


class Participant(Base):
    __tablename__ = "chat_participants"
    group_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("chat_groups.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    admin: Mapped[bool]


class GroupMessage(Base):
    __tablename__ = "chat_group_messages"
    __table_args__ = (Index("ix_chat_history", "group_id", "created_at", "id"),)
    id: Mapped[str] = mapped_column(GUID, primary_key=True, default=generate_uuid)
    group_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("chat_groups.id", ondelete="CASCADE")
    )
    author_id: Mapped[str | None] = mapped_column(
        GUID, ForeignKey("users.id", ondelete="SET NULL")
    )
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(default=utc_now)


class GroupAttachment(Base):
    __tablename__ = "chat_group_attachments"
    message_id: Mapped[str] = mapped_column(
        GUID, ForeignKey("chat_group_messages.id", ondelete="CASCADE"), primary_key=True
    )
    filename: Mapped[str] = mapped_column(String(255))
    content: Mapped[bytes] = mapped_column(LargeBinary)
