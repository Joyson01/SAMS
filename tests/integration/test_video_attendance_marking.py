"""Video attendance marks through the ORM session, only for the session roster, once per student."""
from contextlib import asynccontextmanager
from datetime import date, time

import pytest
from sqlalchemy import select

from backend.app.models.entities import AttendanceRecord, MediaProcessingJob, Student
from backend.app.schemas.attendance import SessionCreate
from backend.app.services import media_attendance_service as mas
from backend.app.services.attendance_service import AttendanceService


def _student(code, class_name):
    return Student(student_code=code, roll_number=code, first_name="Test", last_name=code,
                   email=f"{code.lower()}@example.com", department="Computer Engineering", class_name=class_name)


@pytest.mark.asyncio
async def test_video_job_marks_roster_students_once(test_db_session, monkeypatch, tmp_path):
    db = test_db_session
    sess = await AttendanceService.create_session(db, SessionCreate(
        class_name="TE-B", subject="TCS", room="CR 26", scheduled_date=date(2026, 8, 31),
        start_time=time(12, 0), end_time=time(13, 0),
    ))
    on_roster, other_class = _student("VID-1", "TE-B"), _student("VID-2", "SE-A")
    db.add_all([on_roster, other_class])
    video = tmp_path / "lecture.mp4"
    video.write_bytes(b"x")
    job = MediaProcessingJob(session_id=sess.id, media_type="VIDEO", filename="lecture.mp4",
                             file_path=str(video), status="QUEUED")
    db.add(job)
    await db.commit()

    calls = []

    def fake_video(**kwargs):
        calls.append(kwargs)
        hits = [{"student_id": s.id, "similarity": 0.8, "detections": 3, "time_range": "00:01 - 00:05"}
                for s in (on_roster, other_class)]
        return {"frames_processed": 3, "faces_detected": 2, "students_recognized": 2, "unknown_faces": 0,
                "attendance_marked": 0, "duplicates_skipped": 0, "results": hits,
                "recognized_students": [dict(h) for h in hits], "unresolved_faces": []}

    monkeypatch.setattr(mas.media_processing_service, "process_video_attendance", fake_video)

    @asynccontextmanager
    async def same_session():
        yield db

    for _ in range(2):  # second run must not create a duplicate
        await mas.MediaAttendanceService.process_video_background(job.id, session_factory=same_session)

    assert all(c["session_id"] is None for c in calls), "worker thread must not write attendance itself"
    records = (await db.scalars(select(AttendanceRecord).where(AttendanceRecord.session_id == sess.id))).all()
    assert [(r.student_id, r.status, r.source) for r in records] == [(on_roster.id, "PRESENT", "MEDIA_VIDEO")]

    await db.refresh(job)
    assert job.status == "COMPLETED"
    assert job.attendance_marked_count == 0  # last run: already present
    statuses = {r["student_id"]: r["status"] for r in job.summary_json["results"]}
    assert statuses == {on_roster.id: "already_marked", other_class.id: "not_in_roster"}
