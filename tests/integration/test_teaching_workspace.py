from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from backend.app.api.v1 import teaching
from backend.app.models.academic_records import AcademicEvent
from backend.app.models.entities import AuditLog


@pytest.mark.asyncio
async def test_timetable_logbook_scope_changes_and_review(
    staff_client, test_db_session, monkeypatch
):
    client = staff_client
    admin = client.headers["Authorization"]
    now = datetime(2026, 12, 1, 10, 15, tzinfo=ZoneInfo("Asia/Kolkata"))
    monkeypatch.setattr(teaching, "local_now", lambda: now)
    today = now.date()
    base = "/api/v1/teaching"
    section = (
        await client.post(
            "/api/v1/classes",
            json={"name": "GRADE-VI", "department": "Arts", "section": "M"},
        )
    ).json()
    other_class = (
        await client.post(
            "/api/v1/classes",
            json={"name": "GRADE-VII", "department": "Arts", "section": "M"},
        )
    ).json()
    teachers = []
    for name in ("teacher_primary", "teacher_cover", "teacher_outside"):
        account = await client.post(
            "/api/v1/auth/users",
            json={
                "username": name,
                "email": name + "@example.com",
                "full_name": name,
                "role": "FACULTY",
                "password": "Teaching1234",
            },
        )
        assert account.status_code == 201, account.text
        teacher = account.json()["id"]
        if name != "teacher_outside":
            assert (
                await client.put(
                    "/api/v1/teacher-assignments/" + teacher,
                    json={"class_ids": [section["id"], other_class["id"]]},
                )
            ).status_code == 200
        token = (
            await client.post(
                "/api/v1/auth/login",
                json={"username_or_email": name, "password": "Teaching1234"},
            )
        ).json()["access_token"]
        teachers.append((teacher, "Bearer " + token))

    def payload(section, room):
        return {
            "class_id": section["id"],
            "entry_type": "SUBJECT",
            "day_of_week": "Tuesday",
            "start_time": "10:00",
            "end_time": "11:00",
            "room": room,
            "label": "Marathi",
        }

    async def create_slot(section, room):
        return await client.post(
            "/api/v1/classes/" + section["id"] + "/timetable",
            json=payload(section, room),
        )

    slot = (await create_slot(section, "CR1")).json()
    sid = slot["id"]
    assert (await create_slot(other_class, "CR1")).status_code == 409
    assert (await create_slot(section, "CR2")).status_code == 409
    other_slot = (await create_slot(other_class, "CR2")).json()["id"]
    assert (
        await client.put(f"{base}/owner/{sid}", json={"teacher_id": teachers[0][0]})
    ).status_code == 200
    assert (
        await client.put(
            f"{base}/owner/{other_slot}", json={"teacher_id": teachers[0][0]}
        )
    ).status_code == 409
    assert (
        await client.put(f"{base}/owner/{sid}", json={"teacher_id": teachers[2][0]})
    ).status_code == 422
    client.headers["Authorization"] = teachers[0][1]
    dash = (await client.get(base + "/dashboard")).json()
    assert (
        dash["total"] == 1
        and dash["lectures"][0]["status"] == "CURRENT"
        and dash["pending_logbook"] == 1
    )
    assert (
        await client.get(f"{base}/roster/{sid}", params={"day": today})
    ).status_code == 200
    client.headers["Authorization"] = teachers[2][1]
    assert not (await client.get(base + "/dashboard")).json()["lectures"]
    assert (
        await client.get(f"{base}/roster/{sid}", params={"day": today})
    ).status_code == 403
    uri = f"{base}/logbook/{sid}/{today}"
    assert (await client.put(uri, json={"topic": "Unauthorized"})).status_code == 403
    client.headers["Authorization"] = admin
    uri_change = f"{base}/exception/{sid}/{today}"
    assert (
        await client.put(
            uri_change, json={"kind": "CANCEL", "reason": "School meeting"}
        )
    ).status_code == 200
    client.headers["Authorization"] = teachers[0][1]
    assert (await client.get(base + "/dashboard")).json()["lectures"][0][
        "status"
    ] == "CANCELLED"
    assert (await client.put(uri, json={})).status_code == 409
    client.headers["Authorization"] = admin
    assert (
        await client.put(
            uri_change,
            json={
                "kind": "SUBSTITUTE",
                "teacher_id": teachers[1][0],
                "reason": "Cover",
            },
        )
    ).status_code == 200
    client.headers["Authorization"] = teachers[0][1]
    assert not (await client.get(base + "/dashboard")).json()["lectures"]
    client.headers["Authorization"] = teachers[1][1]
    assert (await client.get(base + "/dashboard")).json()["lectures"][0]["substitute"]
    assert (await client.put(uri, json={"submit": True})).status_code == 422
    draft = await client.put(uri, json={"topic": "Phonics"})
    assert draft.status_code == 200, draft.text
    entry = draft.json()
    assert entry["revision"] == 1 and entry["status"] == "DRAFT"
    assert (await client.put(uri, json={"topic": "Stale"})).status_code == 409
    approved_form = {
        "topic": "Phonics",
        "chapter": "Chapter 1",
        "submit": True,
        "completed": True,
        "revision": 1,
    }
    submitted = (await client.put(uri, json=approved_form)).json()
    assert submitted["revision"] == 2 and submitted["status"] == "SUBMITTED"
    assert (
        len((await client.get(base + "/logbook?division=M&subject=Marathi")).json())
        == 1
    )
    assert not (await client.get(base + "/logbook?division=X")).json()
    assert (await client.put(uri, json=approved_form)).status_code == 409
    client.headers["Authorization"] = admin
    review = f"{base}/review/{entry['id']}"
    assert (
        await client.post(
            review, json={"decision": "RETURNED", "note": "Add examples", "revision": 2}
        )
    ).status_code == 200
    client.headers["Authorization"] = teachers[1][1]
    assert (
        await client.put(uri, json={**approved_form, "revision": 3})
    ).status_code == 200
    assert (await client.get(base + "/dashboard")).json()["completed"] == 1
    client.headers["Authorization"] = admin
    assert (
        await client.post(review, json={"decision": "APPROVED", "revision": 4})
    ).status_code == 200
    assert (await client.put(uri_change, json={"kind": "RESTORE"})).status_code == 409
    actions = (
        await test_db_session.scalars(
            select(AuditLog.action).where(AuditLog.entity_id == entry["id"])
        )
    ).all()
    assert actions.count("REVIEW_LOGBOOK") == 2 and "SAVE_LOGBOOK" in actions
    next_week = today + timedelta(days=7)
    test_db_session.add(
        AcademicEvent(
            title="Winter break",
            description="",
            category="Holiday",
            start_date=next_week,
            end_date=next_week,
            location="",
            class_ids=[section["id"]],
            division="M",
            roles=["FACULTY"],
            priority="Normal",
            status="PUBLISHED",
            published_at=now,
        )
    )
    await test_db_session.commit()
    client.headers["Authorization"] = teachers[0][1]
    week = await client.get(base + "/schedule", params={"start": next_week, "days": 7})
    assert week.status_code == 200 and week.json()["lectures"][0]["status"] == "HOLIDAY"


@pytest.mark.asyncio
async def test_recent_logbook_uses_seven_local_calendar_dates(
    test_db_session, monkeypatch
):
    """At 00:10 in Kolkata the oldest included local date is six days ago."""
    from backend.app.models.entities import ClassSection, TimetableEntry, User
    from backend.app.models.teaching import TeachingLogbook

    now = datetime(2026, 12, 2, 0, 10, tzinfo=ZoneInfo("Asia/Kolkata"))
    monkeypatch.setattr(teaching, "local_now", lambda: now)
    user = User(
        username="midnight",
        full_name="Midnight Teacher",
        email="midnight@example.com",
        password_hash="unused",
        role="FACULTY",
    )
    section = ClassSection(name="TIMEZONE", department="Arts")
    test_db_session.add_all([user, section])
    await test_db_session.flush()
    slot = TimetableEntry(
        class_id=section.id,
        day_of_week="Tuesday",
        start_time="09:00",
        end_time="10:00",
        label="History",
    )
    test_db_session.add(slot)
    await test_db_session.flush()
    for days_ago in (0, 6, 7):
        test_db_session.add(
            TeachingLogbook(
                slot_id=slot.id,
                day=now.date() - timedelta(days=days_ago),
                teacher_id=user.id,
                class_name=section.name,
                division="B",
                subject="History",
                period=1,
                chapter="Chapter one",
                topic="Chronology",
                objectives="",
                method="",
                homework="",
                remarks="",
                completed=True,
                status="SUBMITTED",
            )
        )
    await test_db_session.commit()
    result = await teaching.dashboard(test_db_session, user)
    assert [entry["day"] for entry in result["recent"]] == [
        now.date(),
        now.date() - timedelta(days=6),
    ]
