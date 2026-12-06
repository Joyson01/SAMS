from datetime import datetime, time
from zoneinfo import ZoneInfo

import pytest
from backend.app.core.config import settings
from backend.app.core.security import get_current_user
from backend.app.main import app
from backend.app.models.entities import (
    AttendanceRecord,
    AttendanceSession,
    ClassSection,
    Student,
    Subject,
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
    subject = Subject(name="Science", code="SCI", department="CS")
    lab_slot = TimetableEntry(
        class_id=section.id, day_of_week=today.strftime("%A"), start_time="10:00",
        end_time="12:00", label="Science practical", room="L5",
    )
    db.add_all([subject, lab_slot])
    await db.flush()
    theory = AttendanceSession(
        session_code="TEST-THEORY", subject_id=subject.id, class_name=section.name,
        subject=subject.name, room="CR-02", scheduled_date=today, start_time=time(9), end_time=time(10),
    )
    lab = AttendanceSession(
        session_code="TEST-PRACTICAL", subject_id=subject.id, class_name=section.name,
        subject=subject.name, room="TBD", timetable_entry_id=lab_slot.id,
        scheduled_date=today, start_time=time(10), end_time=time(12),
    )
    db.add_all([theory, lab])
    await db.flush()
    db.add_all([
        AttendanceRecord(student_id=student.id, session_id=theory.id, status="PRESENT"),
        AttendanceRecord(student_id=student.id, session_id=lab.id, status="ABSENT"),
    ])
    await db.commit()
    ids = {role: user.id for role, user in users.items()}

    def login(role):
        async def actor():
            return await db.get(User, ids[role])

        app.dependency_overrides[get_current_user] = actor

    prefix = "/api/v1/academic-workspace"
    login("STUDENT")
    overview = (await client.get(prefix + "/overview")).json()
    assert next(row for row in overview["schedule"] if row["id"] == entry.id)["status"] == "Cancelled"
    assert overview["subjects"] == [
        {"name": "Science", "session_type": "practical", "attended": 0, "recorded": 1},
        {"name": "Science", "session_type": "theory", "attended": 1, "recorded": 1},
    ]
    detail = (await client.get("/api/v1/auth/my-attendance")).json()
    assert {row["session_type"]: row["status"] for row in detail["items"]} == {
        "practical": "ABSENT", "theory": "PRESENT",
    }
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
