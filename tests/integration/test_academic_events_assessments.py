import pytest
from backend.app.core.security import get_current_user
from backend.app.main import app
from backend.app.models.entities import (
    ClassSection,
    ClassSubject,
    Student,
    Subject,
    TeacherClassAssignment,
    User,
    UserStudentLink,
)


@pytest.mark.asyncio
async def test_events_and_marks_publication_scope_history_and_concurrency(
    client, test_db_session
):
    db = test_db_session
    actors = {}
    for name, role in [
        ("admin", "ADMIN"),
        ("teacher", "FACULTY"),
        ("other", "FACULTY"),
        ("learner", "STUDENT"),
        ("outside", "STUDENT"),
    ]:
        actors[name] = User(
            username=name,
            full_name=name,
            role=role,
            email=name + "@example.com",
            password_hash="unused",
        )
        db.add(actors[name])
    section = ClassSection(name="QA-A", section="A", department="QA")
    subject = Subject(code="QA01", name="Science", department="QA")
    student = Student(
        first_name="Test",
        last_name="Student",
        department="QA",
        class_name="QA-A",
        section="A",
        roll_number="1",
        student_code="QA01",
        email="s@example.com",
    )
    second = Student(
        first_name="External",
        last_name="Student",
        department="QA",
        class_name="QA-B",
        section="B",
        roll_number="2",
        student_code="QA02",
        email="s2@example.com",
    )
    db.add_all([section, subject, student, second])
    await db.flush()
    db.add_all(
        [
            ClassSubject(class_id=section.id, subject_id=subject.id),
            TeacherClassAssignment(
                teacher_id=actors["teacher"].id, class_id=section.id
            ),
            UserStudentLink(student_id=student.id, user_id=actors["learner"].id),
            UserStudentLink(student_id=second.id, user_id=actors["outside"].id),
        ]
    )
    await db.commit()
    sid = student.id
    actor_ids = {key: user.id for key, user in actors.items()}

    def login(name):
        async def actor():
            return await db.get(User, actor_ids[name])

        app.dependency_overrides[get_current_user] = actor

    events = "/api/v1/academic-events"
    marks = "/api/v1/assessments"
    login("admin")
    payload = {
        "title": "Test day",
        "description": "Schedule",
        "start_date": "2026-12-01",
        "end_date": "2026-12-01",
        "category": "Examination",
        "roles": ["STUDENT", "FACULTY"],
        "class_ids": [section.id],
        "division": "A",
    }
    event = (await client.post(events, json=payload)).json()
    login("learner")
    assert (await client.get(events)).json() == []
    assert (await client.post(events, json=payload)).status_code == 403
    login("admin")
    payload["status"] = "PUBLISHED"
    assert (
        await client.put(
            events + "/" + event["id"], params={"version": 1}, json=payload
        )
    ).status_code == 200
    assert (
        await client.put(
            events + "/" + event["id"], params={"version": 1}, json=payload
        )
    ).status_code == 409
    for who, visible in [
        ("outside", False),
        ("other", False),
        ("learner", True),
        ("teacher", True),
    ]:
        login(who)
        listing = (await client.get(events)).json()
        assert bool(listing) == visible
    login("admin")
    payload["status"] = "CANCELLED"
    assert (
        await client.put(
            events + "/" + event["id"], params={"version": 2}, json=payload
        )
    ).status_code == 200
    login("learner")
    assert (await client.get(events)).json()[0]["status"] == "CANCELLED"
    login("teacher")
    setup = {
        "title": "Test 1",
        "kind": "Class Test 1",
        "subject_id": subject.id,
        "class_id": section.id,
        "maximum": 20,
        "academic_year": "2026–27",
    }
    a = await client.post(marks, json=setup)
    assert a.status_code == 201, a.text
    aid = a.json()["id"]
    assert (await client.post(marks, json=setup)).status_code == 409
    url = marks + "/" + aid
    assert (await client.get(url)).json()["rows"][0]["status"] == "UNENTERED"
    assert (await client.get(marks + "/summary")).json()["pending_submissions"] == 1
    login("other")
    assert (await client.get(url)).status_code == 404
    assert (await client.post(marks, json=setup)).status_code == 404
    login("teacher")
    # Keep IDs outside SQLAlchemy instances so failed requests may roll back the session.
    row = {"student_id": sid, "status": "SCORED", "score": 0, "remarks": "Checked"}
    assert (
        await client.put(url, json={"version": 1, "action": "submit", "rows": []})
    ).status_code == 422
    assert (
        await client.put(url, json={"version": 1, "rows": [{**row, "score": 21}]})
    ).status_code == 422
    assert (
        await client.put(url, json={"version": 1, "rows": [row, row]})
    ).status_code == 422
    assert (
        await client.put(url, json={"version": 1, "rows": [row]})
    ).status_code == 200
    assert (
        await client.put(url, json={"version": 1, "rows": [row]})
    ).status_code == 409
    assert (
        await client.put(url, json={"version": 2, "action": "submit", "rows": []})
    ).status_code == 200
    assert (
        await client.put(url, json={"version": 3, "action": "publish", "rows": []})
    ).status_code == 403
    login("learner")
    assert (await client.get(marks + "/mine")).json() == []
    login("admin")
    assert (
        await client.put(url, json={"version": 3, "action": "publish", "rows": []})
    ).status_code == 200
    login("learner")
    result = (await client.get(marks + "/mine")).json()
    assert len(result) == 1 and result[0]["score"] == 0 and result[0]["published_at"]
    login("outside")
    assert (await client.get(marks + "/mine")).json() == []
    login("admin")
    assert (
        await client.put(
            url,
            json={"version": 4, "rows": [{**row, "status": "EXEMPT", "score": None}]},
        )
    ).status_code == 200
    changes = (await client.get(url + "/history")).json()
    assert any(
        h["action"] == "CORRECT"
        and h["before"]["score"] == 0
        and h["after"]["status"] == "EXEMPT"
        for h in changes
    )
