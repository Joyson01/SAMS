from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from backend.app.core.config import settings
from backend.app.core.security import get_current_user
from backend.app.main import app
from backend.app.models.entities import (
    ClassSection,
    Student,
    TeacherClassAssignment,
    TimetableEntry,
    User,
    UserStudentLink,
)
from backend.app.models.teaching import TeachingException


@pytest.mark.asyncio
async def test_academic_workspace_scope_and_schedule(client, test_db_session):
    db = test_db_session
    users = {
        role: User(
            username=role,
            email=f"{role}@example.org",
            full_name=role,
            password_hash="unused",
            role=role,
        )
        for role in ("STUDENT", "ADMIN", "FACULTY")
    }
    student = Student(
        first_name="Example",
        last_name="Student",
        student_code="ID-1",
        roll_number="1",
        department="CS",
        class_name="A",
        section="B",
        email="example@example.org",
    )
    section = ClassSection(name="A", section="B", department="CS")
    db.add_all([*users.values(), student, section])
    await db.flush()
    today = datetime.now(ZoneInfo(settings.INSTITUTION_TIMEZONE)).date()
    entry = TimetableEntry(
        class_id=section.id,
        day_of_week=today.strftime("%A"),
        start_time="09:00",
        end_time="10:00",
        label="Science",
        entry_type="LECTURE",
        status="ACTIVE",
    )
    db.add_all(
        [
            entry,
            UserStudentLink(user_id=users["STUDENT"].id, student_id=student.id),
            TeacherClassAssignment(teacher_id=users["FACULTY"].id, class_id=section.id),
        ]
    )
    await db.flush()
    db.add(TeachingException(slot_id=entry.id, day=today, kind="CANCEL", reason="QA"))
    await db.commit()
    ids = {role: user.id for role, user in users.items()}

    def login(role):
        async def actor():
            return await db.get(User, ids[role])

        app.dependency_overrides[get_current_user] = actor

    prefix = "/api/v1/academic-workspace"
    login("STUDENT")
    assert (await client.get(prefix + "/overview")).json()["schedule"][0][
        "status"
    ] == "Cancelled"
    assert (await client.get(prefix + "/teachers")).status_code == 403
    login("FACULTY")
    assert (await client.get(prefix + "/my-classes")).json()[0]["name"] == "A"
    teacher = (await client.get(prefix + "/teachers")).json()[0]
    update = dict(full_name="Updated Teacher", department="Math")
    assert (
        await client.put(prefix + "/teachers/" + teacher["id"], json=update)
    ).status_code == 403
    login("ADMIN")
    assert (
        await client.put(prefix + "/teachers/" + teacher["id"], json=update)
    ).status_code == 200
    assert (await client.get(prefix + "/teachers")).json()[0][
        "full_name"
    ] == "Updated Teacher"
