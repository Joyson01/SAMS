from datetime import timezone
from secrets import token_urlsafe
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select

from backend.app.api.v1.classroom import visible_classes, GroupMessageInput
from backend.app.api.v1.chat_events import channel, publish
from backend.app.core.security import require_roles
from backend.app.database.session import get_db
from backend.app.models.chat_group import Group, Participant, GroupMessage, GroupAttachment
from backend.app.models.entities import ClassSection, User, Student, UserStudentLink
from backend.app.services.audit_service import record_student_activity
from backend.app.services.chat_attachments import attachment_response, process_office, read_attachment

router = APIRouter(prefix="/whatscat/groups", tags=["WhatsCat"])
allowed = require_roles("STUDENT", "ADMIN", "FACULTY")
group_creators = require_roles("ADMIN", "FACULTY")


class Create(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    class_id: str
    description: str = Field(default="", max_length=500)
    kind: Literal["project", "subject", "announcement"]
    restricted: bool = False
    members: list[str] = Field(default_factory=list, max_length=250)


class Change(BaseModel):
    action: Literal[
        "add", "remove", "promote", "demote", "leave", "restrict", "open", "rename"
    ]
    target: str = Field(default="", max_length=80)


async def check_class(db, user, class_id):
    if user.role not in {"STUDENT", "FACULTY", "ADMIN"} or not await db.scalar(
        visible_classes(user).where(ClassSection.id == class_id)
    ):
        raise HTTPException(403, "Class access required.")


async def access(db, user, gid, lock=False):
    group = await db.get(Group, gid, with_for_update=lock)
    member = await db.get(Participant, (gid, user.id))
    if not group or not member:
        raise HTTPException(403, "Group membership required.")
    await check_class(db, user, group.class_id)
    return group, member


def roster(class_id):
    return (
        select(User.id, User.full_name)
        .join(UserStudentLink, UserStudentLink.user_id == User.id)
        .join(Student, Student.id == UserStudentLink.student_id)
        .join(ClassSection, ClassSection.name == Student.class_name)
        .where(
            ClassSection.id == class_id,
            Student.section == ClassSection.section,
            Student.department == ClassSection.department,
            Student.status == "ACTIVE",
            User.role == "STUDENT",
            User.is_active.is_(True),
        )
    )


@router.get("/roster/{class_id}")
async def candidates(class_id: str, db=Depends(get_db), user=Depends(allowed)):
    await check_class(db, user, class_id)
    return [
        dict(id=i, name=n)
        for i, n in await db.execute(roster(class_id))
        if i != user.id
    ]


def summary(group, member):
    return dict(
        id=group.id,
        name=group.name,
        kind=group.kind,
        class_id=group.class_id,
        restricted=group.restricted,
        admin=member.admin,
        description=group.description,
        invite=group.invite if member.admin else None,
    )


@router.get("")
async def groups(db=Depends(get_db), user=Depends(allowed)):
    rows = await db.execute(
        select(Group, Participant)
        .join(Participant)
        .where(
            Participant.user_id == user.id, Group.class_id.in_(visible_classes(user))
        )
    )
    return [summary(g, m) for g, m in rows]


async def save(db, group, user, text):
    db.add(GroupMessage(group_id=group.id, body=user.full_name + " " + text))
    record_student_activity(
        db, user, "GROUP_CHANGE", "ChatGroup", group.id, metadata={"change": text}
    )
    await db.commit()
    publish(channel("group", group.id), "message.new")


@router.post("", status_code=201)
async def create(payload: Create, db=Depends(get_db), user=Depends(group_creators)):
    await check_class(db, user, payload.class_id)
    ids = set(payload.members) - {user.id}
    if not ids.issubset(set(await db.scalars(roster(payload.class_id)))):
        raise HTTPException(403, "Choose students in this class.")
    group = Group(
        name=payload.name.strip(),
        description=payload.description,
        class_id=payload.class_id,
        kind=payload.kind,
        restricted=payload.restricted or payload.kind == "announcement",
        invite=token_urlsafe(24),
    )
    db.add(group)
    await db.flush()
    owner = Participant(group_id=group.id, user_id=user.id, admin=True)
    db.add(owner)
    db.add_all(Participant(group_id=group.id, user_id=i, admin=False) for i in ids)
    await save(db, group, user, "created the group")
    return summary(group, owner)


@router.post("/join/{code}")
async def join(code: str, db=Depends(get_db), user=Depends(allowed)):
    group = await db.scalar(select(Group).where(Group.invite == code).with_for_update())
    if not group:
        raise HTTPException(404, "Invite expired.")
    await check_class(db, user, group.class_id)
    member = await db.get(Participant, (group.id, user.id))
    if not member:
        member = Participant(group_id=group.id, user_id=user.id, admin=False)
        db.add(member)
        await save(db, group, user, "joined the group")
    return summary(group, member)


@router.get("/{gid}/members")
async def members(gid: str, db=Depends(get_db), user=Depends(allowed)):
    await access(db, user, gid)
    rows = await db.execute(
        select(User.id, User.full_name, Participant.admin)
        .join(Participant, Participant.user_id == User.id)
        .where(Participant.group_id == gid)
    )
    return [dict(id=i, name=n, admin=a) for i, n, a in rows]


@router.post("/{gid}/manage")
async def manage(gid: str, change: Change, db=Depends(get_db), user=Depends(allowed)):
    group, member = await access(db, user, gid, True)
    action, target = change.action, change.target.strip()
    if not member.admin and action != "leave":
        raise HTTPException(403, "Group admin required.")
    if action == "rename":
        if not target:
            raise HTTPException(422, "Enter a name.")
        group.name = target
        text = "renamed the group to " + target
    elif action in ("restrict", "open"):
        if group.kind == "announcement" and action == "open":
            raise HTTPException(403, "Announcements are staff-only.")
        group.restricted = action == "restrict"
        text = "changed posting permissions"
    else:
        if action == "leave":
            target = user.id
        person = await db.get(User, target)
        item = await db.get(Participant, (gid, target))
        if action == "add":
            if item or target not in set(await db.scalars(roster(group.class_id))):
                raise HTTPException(409, "Choose another class member.")
            db.add(Participant(group_id=gid, user_id=target, admin=False))
        elif not item:
            raise HTTPException(404, "Member unavailable.")
        elif action == "promote":
            if group.kind == "announcement" and person.role == "STUDENT":
                raise HTTPException(403, "Announcements are staff-only.")
            item.admin = True
        else:
            if item.admin and not await db.scalar(
                select(Participant.user_id).where(
                    Participant.group_id == gid,
                    Participant.user_id != target,
                    Participant.admin.is_(True),
                )
            ):
                raise HTTPException(409, "Promote another admin first.")
            if action == "demote":
                item.admin = False
            else:
                await db.delete(item)
                group.invite = token_urlsafe(24)
        text = (
            "left the group"
            if action == "leave"
            else {
                "add": "added",
                "remove": "removed",
                "promote": "promoted",
                "demote": "demoted",
            }[action]
            + " "
            + person.full_name
        )
    await save(db, group, user, text)


def serialize(message, author, user, filename=None):
    return dict(
        id=message.id,
        author=author or "WhatsCat",
        body=message.body,
        filename=filename,
        mine=message.author_id == user.id,
        created_at=message.created_at.replace(tzinfo=timezone.utc),
    )


@router.get("/{gid}/messages")
async def history(gid: str, db=Depends(get_db), user=Depends(allowed)):
    await access(db, user, gid)
    rows = await db.execute(
        select(GroupMessage, User.full_name, GroupAttachment.filename)
        .outerjoin(User, User.id == GroupMessage.author_id)
        .outerjoin(GroupAttachment, GroupAttachment.message_id == GroupMessage.id)
        .where(GroupMessage.group_id == gid)
        .order_by(GroupMessage.created_at.desc(), GroupMessage.id.desc())
        .limit(100)
    )
    return [serialize(m, n, user, filename) for m, n, filename in reversed(rows.all())]


@router.post("/{gid}/messages", status_code=201)
async def send(
    gid: str, payload: GroupMessageInput, db=Depends(get_db), user=Depends(allowed)
):
    group, member = await access(db, user, gid, True)
    if group.restricted and not member.admin:
        raise HTTPException(403, "Only group admins can post.")
    message = GroupMessage(group_id=gid, author_id=user.id, body=payload.body)
    db.add(message)
    await db.commit()
    publish(channel("group", gid), "message.new")
    return serialize(message, user.full_name, user)


@router.post("/{gid}/attachments", status_code=201)
async def upload_group_attachment(gid: str, file: UploadFile = File(...),
                                  db=Depends(get_db), user=Depends(allowed)):
    group, member = await access(db, user, gid, True)
    if group.restricted and not member.admin:
        raise HTTPException(403, "Only group admins can post.")
    filename, content = await read_attachment(file)
    message = GroupMessage(group_id=gid, author_id=user.id, body="")
    db.add(message)
    await db.flush()
    db.add(GroupAttachment(message_id=message.id, filename=filename, content=content))
    record_student_activity(db, user, "SHARE_FILE", "GroupMessage", message.id,
                            metadata={"file_name": filename, "file_size_bytes": len(content)})
    await db.commit()

    publish(channel("group", gid), "message.new")
    return serialize(message, user.full_name, user, filename)


async def find_group_attachment(db, user, gid, message_id):
    await access(db, user, gid)
    attachment = await db.scalar(select(GroupAttachment)
        .join(GroupMessage, GroupMessage.id == GroupAttachment.message_id)
        .where(GroupAttachment.message_id == message_id, GroupMessage.group_id == gid))
    if attachment is None:
        raise HTTPException(404, "Attachment not found.")
    return attachment


@router.get("/{gid}/attachments/{message_id}")
async def download_group_attachment(gid: str, message_id: str,
                                    db=Depends(get_db), user=Depends(allowed)):
    attachment = await find_group_attachment(db, user, gid, message_id)
    return attachment_response(attachment)


@router.get("/{gid}/attachments/{message_id}/office")
async def preview_group_attachment(gid: str, message_id: str,
                                   db=Depends(get_db), user=Depends(allowed)):
    attachment = await find_group_attachment(db, user, gid, message_id)
    return await process_office(attachment)
