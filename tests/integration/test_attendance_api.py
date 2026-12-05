import pytest
from datetime import date


@pytest.mark.asyncio
async def test_attendance_api_rest_workflow(staff_client):
    # 1. Create a Student
    stu_resp = await staff_client.post(
        "/api/v1/students",
        json={
            "first_name": "Kavya",
            "last_name": "Nair",
            "student_code": "STU-KAVYA",
            "roll_number": "ECE-101",
            "department": "ECE",
            "class_name": "ECE-3A",
            "section": "A",
            "email": "kavya@campus.edu",
        },
    )
    assert stu_resp.status_code == 201
    student_id = stu_resp.json()["id"]

    # 2. Create Attendance Session with future start time for today
    sess_payload = {
        "session_code": "SESS-ECE-3A-01",
        "class_name": "ECE-3A",
        "subject": "Digital Signal Processing",
        "room": "DSP-Lab",
        "scheduled_date": str(date.today()),
        "start_time": "23:00:00",
        "end_time": "23:59:00",
    }
    create_sess_resp = await staff_client.post("/api/v1/attendance/sessions", json=sess_payload)
    assert create_sess_resp.status_code == 201
    session_id = create_sess_resp.json()["id"]

    # 3. List Sessions
    list_resp = await staff_client.get("/api/v1/attendance/sessions?class_name=ECE-3A")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) >= 1

    # 4. Start Session
    start_resp = await staff_client.put(f"/api/v1/attendance/sessions/{session_id}/start")
    assert start_resp.status_code == 200
    assert start_resp.json()["status"] == "ACTIVE"

    details = await staff_client.get(f"/api/v1/attendance/sessions/{session_id}")
    assert details.status_code == 200
    assert details.json()["status"] == "ACTIVE"
    presence = await staff_client.get(f"/api/v1/attendance/sessions/{session_id}/presence")
    assert presence.status_code == 200
    assert presence.json() == []

    # 5. Mark Attendance
    mark_payload = {
        "student_id": student_id,
        "confidence": 0.89,
        "track_id": 42,
        "liveness_score": 0.96,
        "remarks": "Verified via Camera-1",
    }
    mark_resp = await staff_client.post(f"/api/v1/attendance/sessions/{session_id}/mark", json=mark_payload)
    assert mark_resp.status_code == 200
    record_id = mark_resp.json()["id"]
    assert mark_resp.json()["status"] == "PRESENT"
    assert mark_resp.json()["confidence"] == 0.89

    # 6. Query Session Records
    records_resp = await staff_client.get(f"/api/v1/attendance/sessions/{session_id}/records")
    assert records_resp.status_code == 200
    assert len(records_resp.json()) == 1

    # 7. Manual Override
    override_payload = {
        "status": "MANUAL_PRESENT",
        "remarks": "Corrected by Teacher in charge",
    }
    override_resp = await staff_client.put(f"/api/v1/attendance/records/{record_id}/override", json=override_payload)
    assert override_resp.status_code == 200
    assert override_resp.json()["status"] == "MANUAL_PRESENT"

    # 8. Close Session
    close_resp = await staff_client.put(f"/api/v1/attendance/sessions/{session_id}/close?auto_mark_absent=false")
    assert close_resp.status_code == 200
    assert close_resp.json()["status"] == "COMPLETED"

    # 9. Get Student Attendance History
    history_resp = await staff_client.get(f"/api/v1/attendance/students/{student_id}")
    assert history_resp.status_code == 200
    assert history_resp.json()["total_sessions"] == 1
    assert history_resp.json()["present_sessions"] == 1



@pytest.mark.asyncio
async def test_batch_failure_leaves_no_marks_and_retry_respects_zero_grace(staff_client, monkeypatch):
    from datetime import datetime, timezone
    from backend.app.services import attendance_service
    from backend.app.services.presence_service import presence_manager

    now = datetime(2026, 1, 12, 9, 1, tzinfo=timezone.utc)
    monkeypatch.setattr(attendance_service, "_utc_now", lambda: now)
    student = await staff_client.post("/api/v1/students", json={
        "first_name": "Test", "last_name": "Student", "student_code": "B1", "roll_number": "B1",
        "department": "CS", "class_name": "Batch", "section": "A", "email": "batch@example.com",
    })
    assert student.status_code == 201
    student_id = student.json()["id"]
    created = await staff_client.post("/api/v1/attendance/sessions", json={
        "class_name": "Batch", "subject": "Databases", "room": "1",
        "scheduled_date": now.date().isoformat(), "start_time": "09:00", "end_time": "10:00",
        "late_threshold_minutes": 0,
    })
    assert created.status_code == 201
    session_id = created.json()["id"]
    route = f"/api/v1/attendance/sessions/{session_id}"
    assert (await staff_client.put(route + "/start")).status_code == 200

    mark = {"student_id": student_id, "confidence": 0.9}
    failed = await staff_client.post(route + "/batch-mark", json={"records": [mark, {"student_id": "missing"}]})
    assert failed.status_code == 404
    assert (await staff_client.get(route + "/records")).json() == []
    assert not presence_manager.get_session_presence(session_id)

    batch = {"records": [{**mark, "status": "ABSENT"}, mark]}
    response = await staff_client.post(route + "/batch-mark", json=batch)
    assert response.status_code == 200
    first, second = response.json()
    assert first["id"] == second["id"]
    assert [first["status"], second["status"]] == ["ABSENT", "LATE"]
    assert second["remarks"] == "Recovered from ABSENT to LATE"
    retry = await staff_client.post(route + "/batch-mark", json={"records": [mark]})
    assert retry.json()[0]["id"] == second["id"]
    assert len((await staff_client.get(route + "/records")).json()) == 1


@pytest.mark.asyncio
async def test_session_pages_preserve_distinct_sessions_with_the_same_start_time(staff_client, test_db_session):
    from datetime import time
    from backend.app.models.entities import AttendanceSession

    same_start = [
        AttendanceSession(
            session_code=f"PAGE-QA-{index}", class_name="QA Class", subject="Synthetic course", room="QA Room",
            scheduled_date=date(2026, 12, 2), start_time=time(9), end_time=time(10),
        )
        for index in range(3)
    ]
    other_class = AttendanceSession(
        session_code="PAGE-QA-OTHER", class_name="Other Class", subject="Synthetic course", room="QA Room",
        scheduled_date=date(2026, 12, 2), start_time=time(9), end_time=time(10),
    )
    test_db_session.add_all([*same_start, other_class])
    await test_db_session.commit()

    actual = []
    for page in range(1, 4):
        response = await staff_client.get("/api/v1/attendance/sessions", params={
            "page": page, "page_size": 1, "class_name": "QA Class", "scheduled_date": "2026-12-02",
        })
        assert response.status_code == 200
        assert len(response.json()) == 1
        actual.append(response.json()[0]["id"])

    assert actual == sorted((session.id for session in same_start), reverse=True)
