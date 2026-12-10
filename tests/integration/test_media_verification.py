"""Capture-time checks, overrides, media reuse, Teacher IDs and local lecture times.

All media here is synthetic (generated images and test-pattern videos); no real people.
"""

import io
import shutil
from types import SimpleNamespace
import subprocess
from datetime import date, datetime, time, timedelta, timezone

import numpy as np
import pytest
from PIL import Image
from sqlalchemy import func, select

from backend.app.core.clock import institution_tz
from backend.app.models.entities import (
    AttendanceMedia, AttendanceRecord, AttendanceSession, AuditLog, FaceProfile, MediaProcessingJob, Student, User,
)
from backend.app.services import media_verification as mv

pytestmark = pytest.mark.asyncio


# ---------------------------------------------------------------------------
# helpers


def photo(captured: datetime | None = None, *, offset: bool = True, gps: bool = False, seed: int = 1,
          software: str | None = None, size=(640, 480)) -> bytes:
    """A JPEG with optional EXIF capture time; random texture so near-duplicate hashing is meaningful."""
    rng = np.random.default_rng(seed)
    pixels = rng.integers(0, 255, (size[1] // 16, size[0] // 16, 3), dtype=np.uint8)
    image = Image.fromarray(pixels).resize(size)
    exif = Image.Exif()
    exif[0x010F], exif[0x0110] = "Google", "Pixel 7"
    if software:
        exif[0x0131] = software
    if captured is not None:
        exif.get_ifd(0x8769)[0x9003] = captured.strftime("%Y:%m:%d %H:%M:%S")
        if offset:
            text = captured.strftime("%z")
            exif.get_ifd(0x8769)[0x9011] = text[:3] + ":" + text[3:]
    if gps:
        exif.get_ifd(0x8825).update({1: "N", 2: (19.0, 4.0, 30.0), 3: "E", 4: (72.0, 52.0, 0.0)})
    out = io.BytesIO()
    image.save(out, "JPEG", quality=90, exif=exif)
    return out.getvalue()


def local_now() -> datetime:
    return datetime.now(institution_tz()).replace(microsecond=0)


async def seed(db, *, start_offset_min=-10, length_min=60, code="VERIFY", class_name="V"):
    now = local_now()
    start = now + timedelta(minutes=start_offset_min)
    session = AttendanceSession(
        session_code=code, class_name=class_name, subject="Software Engineering", room="CR 1", status="ACTIVE",
        scheduled_date=start.date(), start_time=start.time().replace(tzinfo=None),
        end_time=min((start + timedelta(minutes=length_min)).time().replace(tzinfo=None), time(23, 59)),
    )
    student = Student(student_code=code + "1", roll_number=code + "1", first_name="Synthetic", last_name="Student",
                      email=code.lower() + "@test.edu", department="CS", class_name=class_name)
    db.add_all([session, student])
    await db.flush()
    db.add(FaceProfile(student_id=student.id, embedding_data=[1.0] + [0.0] * 511))
    await db.commit()
    # Plain ids: a request that rolls back expires ORM objects shared with the test session.
    return SimpleNamespace(id=session.id), SimpleNamespace(id=student.id)


@pytest.fixture
def one_face(monkeypatch):
    from backend.app.services import photo_attendance_service as svc

    def install(student_id):
        monkeypatch.setattr(svc, "recognize_photo", lambda image, gallery: [{
            "bbox": [0, 0, 50, 50], "bucket": "VERIFIED", "student_id": student_id, "similarity": 0.9,
            "candidates": [{"student_id": student_id, "score": 0.9}], "quality_flags": [],
        }])
    return install


async def preview(client, session, data, *, header=None, method=None, name="class.jpg"):
    files = [("images", (name, data, "image/jpeg"))]
    if header is not None:
        files.append(("headers", ("header.bin", header, "application/octet-stream")))
    form = {"session_id": session.id}
    if method:
        form["capture_methods"] = method
    response = await client.post("/api/v1/media-attendance/image/preview", data=form, files=files)
    assert response.status_code == 200, response.text
    return response.json()


async def confirm(client, session, student, body, reason=None):
    image = body["images"][0]
    return await client.post("/api/v1/media-attendance/image/confirm", json={
        "session_id": session.id,
        "selections": [{"student_id": student.id, "face_ref": image["faces"][0]["face_ref"]}],
        "media": [{"media_ref": image["media"]["media_ref"], "override_reason": reason}],
    })


# ---------------------------------------------------------------------------
# metadata extraction and timing rules (pure)

DAY = date(2026, 12, 10)
RULES = dict(session_date=DAY, start=time(10), end=time(11), tolerance_minutes=5,
             now=datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc))
IST = timezone(timedelta(hours=5, minutes=30))


@pytest.mark.parametrize("captured,offset,status", [
    (datetime(2026, 12, 10, 10, 20, tzinfo=IST), True, mv.VERIFIED),
    (datetime(2026, 12, 10, 9, 56, tzinfo=IST), True, mv.VERIFIED),          # inside the 5-minute tolerance
    (datetime(2026, 12, 10, 9, 50, tzinfo=IST), True, mv.TIME_MISMATCH),
    (datetime(2026, 12, 10, 14, 35, tzinfo=IST), True, mv.TIME_MISMATCH),
    (datetime(2026, 12, 9, 10, 20, tzinfo=IST), True, mv.DATE_MISMATCH),
    (datetime(2026, 12, 10, 10, 20, tzinfo=IST), False, mv.TIMEZONE_UNCERTAIN),
    (None, True, mv.METADATA_UNAVAILABLE),
])
async def test_timing_statuses(captured, offset, status):
    info = mv.read_image_metadata(photo(captured, offset=offset)[:4096])  # header only, as the browser sends
    result = mv.verify_capture(info, **RULES)
    assert result["status"] == status, result
    assert mv.needs_override(result) is (status != mv.VERIFIED)


async def test_example_from_spec_reports_the_gap():
    info = mv.read_image_metadata(photo(datetime(2026, 12, 10, 14, 35, tzinfo=IST)))
    result = mv.verify_capture(info, **RULES)
    assert result["message"] == "Captured 3 hours 35 minutes after the session ended."
    assert result["difference_minutes"] == 215


async def test_utc_offset_is_converted_to_institution_time():
    # 04:50 UTC is 10:20 in India: inside the lecture.
    info = mv.read_image_metadata(photo(datetime(2026, 12, 10, 4, 50, tzinfo=timezone.utc)))
    assert mv.verify_capture(info, **RULES)["status"] == mv.VERIFIED


async def test_inconsistent_and_future_times():
    future = mv.read_image_metadata(photo(datetime(2026, 12, 10, 18, 0, tzinfo=IST)))
    assert mv.verify_capture(future, **RULES)["status"] == mv.METADATA_INCONSISTENT
    exif = Image.Exif()
    exif.get_ifd(0x8769).update({0x9003: "2026:12:10 10:20:00", 0x9004: "2026:12:10 13:00:00", 0x9011: "+05:30"})
    out = io.BytesIO()
    Image.new("RGB", (64, 64)).save(out, "JPEG", exif=exif)
    conflicting = mv.read_image_metadata(out.getvalue())
    assert mv.verify_capture(conflicting, **RULES)["status"] == mv.METADATA_INCONSISTENT


async def test_edited_file_needs_a_decision_even_when_time_matches():
    info = mv.read_image_metadata(photo(datetime(2026, 12, 10, 10, 20, tzinfo=IST), software="Adobe Photoshop 25.0"))
    result = mv.verify_capture(info, **RULES)
    assert result["status"] == mv.VERIFIED and result["edited"]
    assert mv.needs_override(result)


async def test_gps_is_detected_but_never_returned():
    info = mv.read_image_metadata(photo(datetime(2026, 12, 10, 10, 20, tzinfo=IST), gps=True))
    summary = info.summary()
    assert summary["gps_present"] is True
    assert "19" not in str(summary) and "72" not in str(summary.get("times"))


async def test_live_capture_uses_server_clock():
    inside = mv.verify_capture(None, live=True, **{**RULES, "now": datetime(2026, 12, 10, 4, 45, tzinfo=timezone.utc)})
    assert inside["status"] == mv.LIVE_CAPTURE
    assert mv.verify_capture(None, live=True, **RULES)["status"] == mv.TIME_MISMATCH


async def test_near_duplicate_hash():
    import cv2

    original = cv2.imdecode(np.frombuffer(photo(seed=3), np.uint8), cv2.IMREAD_COLOR)
    smaller = cv2.resize(original, (320, 240))
    other = cv2.imdecode(np.frombuffer(photo(seed=4), np.uint8), cv2.IMREAD_COLOR)
    assert mv.hamming(mv.difference_hash(original), mv.difference_hash(smaller)) <= 6
    assert mv.hamming(mv.difference_hash(original), mv.difference_hash(other)) > 12


def make_video(path, *, creation_time=None, make=None, seconds=2):
    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg is not installed")
    command = ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"testsrc=duration={seconds}:size=160x120:rate=5",
               "-pix_fmt", "yuv420p"]
    if creation_time:
        command += ["-metadata", f"creation_time={creation_time}"]
    if make:
        command += ["-metadata", f"make={make}", "-movflags", "use_metadata_tags"]
    subprocess.run(command + [str(path)], check=True)
    return path


async def test_video_container_time_needs_camera_tags(tmp_path):
    if not shutil.which("ffprobe"):
        pytest.skip("ffprobe is not installed")
    edited = mv.read_video_metadata(str(make_video(tmp_path / "a.mp4", creation_time="2026-12-10T04:50:00Z")))
    assert edited.captured_at is None  # bare container time is what editors write on export
    camera = mv.read_video_metadata(str(make_video(tmp_path / "b.mp4", creation_time="2026-12-10T04:50:00Z",
                                                   make="Google")))
    assert camera.duration_sec and camera.width == 160
    assert mv.verify_capture(camera, **RULES)["status"] == mv.VERIFIED


# ---------------------------------------------------------------------------
# photo preview and confirm


async def test_matching_photo_confirms_without_reason(staff_client, test_db_session, one_face):
    session, student = await seed(test_db_session)
    one_face(student.id)
    body = await preview(staff_client, session, photo(local_now()))
    media = body["images"][0]["media"]
    assert media["verification"]["status"] == "VERIFIED" and not media["needs_override"]
    response = await confirm(staff_client, session, student, body)
    assert response.status_code == 200, response.text
    row = await test_db_session.scalar(select(AttendanceMedia))
    assert row.verification_status == "VERIFIED" and row.override_reason is None
    record = await test_db_session.scalar(select(AttendanceRecord))
    assert record.verification_metadata["media_verification"] == "VERIFIED"


async def test_mismatch_requires_reason_and_is_audited(staff_client, test_db_session, one_face):
    session, student = await seed(test_db_session)
    one_face(student.id)
    body = await preview(staff_client, session, photo(local_now() - timedelta(hours=5)))
    assert body["images"][0]["media"]["verification"]["status"] in {"TIME_MISMATCH", "DATE_MISMATCH"}
    refused = await confirm(staff_client, session, student, body, reason="ok")
    assert refused.status_code == 409
    assert await test_db_session.scalar(select(func.count()).select_from(AttendanceRecord)) == 0
    accepted = await confirm(staff_client, session, student, body, reason="Photo taken in this lecture; camera clock was wrong")
    assert accepted.status_code == 200, accepted.text
    audit = await test_db_session.scalar(select(AuditLog).where(AuditLog.action == "MEDIA_OVERRIDE"))
    assert audit.new_values["reason"].startswith("Photo taken")
    assert audit.new_values["original_metadata"]["device"] == "Google Pixel 7"
    assert audit.new_values["server_time"]
    row = await test_db_session.scalar(select(AttendanceMedia))
    assert row.override_by is not None and row.verification_status in {"TIME_MISMATCH", "DATE_MISMATCH"}


async def test_media_ref_cannot_be_reused_by_another_user_or_session(staff_client, test_db_session, one_face):
    session, student = await seed(test_db_session)
    other, _ = await seed(test_db_session, code="OTHER", class_name="V")
    one_face(student.id)
    body = await preview(staff_client, session, photo(local_now()))
    image = body["images"][0]
    response = await staff_client.post("/api/v1/media-attendance/image/confirm", json={
        "session_id": session.id,
        "selections": [{"student_id": student.id, "face_ref": image["faces"][0]["face_ref"]}],
        "media": [],
    })
    assert response.status_code == 400  # every photo must carry its signed check
    response = await staff_client.post("/api/v1/media-attendance/image/confirm", json={
        "session_id": other.id,
        "selections": [{"student_id": student.id, "face_ref": image["faces"][0]["face_ref"]}],
        "media": [{"media_ref": image["media"]["media_ref"]}],
    })
    assert response.status_code == 400


async def test_header_from_original_is_used_for_resized_upload(staff_client, test_db_session, one_face):
    session, student = await seed(test_db_session)
    one_face(student.id)
    original = photo(local_now(), size=(1280, 960))
    resized = io.BytesIO()
    Image.open(io.BytesIO(original)).resize((640, 480)).save(resized, "JPEG")  # resizing drops EXIF
    without = await preview(staff_client, session, resized.getvalue())
    assert without["images"][0]["media"]["verification"]["status"] == "METADATA_UNAVAILABLE"
    with_header = await preview(staff_client, session, resized.getvalue(), header=original[:256 * 1024])
    assert with_header["images"][0]["media"]["verification"]["status"] == "VERIFIED"


async def test_webcam_capture_is_checked_against_server_time(staff_client, test_db_session, one_face):
    session, student = await seed(test_db_session)
    one_face(student.id)
    body = await preview(staff_client, session, photo(None), method="WEBCAM")
    assert body["images"][0]["media"]["verification"]["status"] == "LIVE_CAPTURE"
    late, _ = await seed(test_db_session, start_offset_min=-180, length_min=60, code="LATE", class_name="V")
    body = await preview(staff_client, late, photo(None), method="WEBCAM")
    assert body["images"][0]["media"]["verification"]["status"] == "TIME_MISMATCH"


async def test_photo_reused_in_another_session_is_flagged(staff_client, test_db_session, one_face):
    first, student = await seed(test_db_session)
    one_face(student.id)
    data = photo(local_now(), seed=7)
    body = await preview(staff_client, first, data)
    assert (await confirm(staff_client, first, student, body)).status_code == 200
    second, _ = await seed(test_db_session, code="SECOND", class_name="V")
    recompressed = io.BytesIO()
    Image.open(io.BytesIO(data)).save(recompressed, "JPEG", quality=60)  # e.g. re-shared copy
    body = await preview(staff_client, second, recompressed.getvalue(), header=data[:4096])
    media = body["images"][0]["media"]
    assert media["reuse"] and media["reuse"][0]["kind"] == "OTHER_SESSION", media["reuse"]
    assert media["needs_override"]
    # Confirming the same photo again in the same session neither duplicates the record nor the evidence row.
    again = await preview(staff_client, first, data)
    assert again["images"][0]["media"]["reuse"][0]["kind"] == "SAME_SESSION"
    assert (await confirm(staff_client, first, student, again)).status_code == 200
    assert await test_db_session.scalar(select(func.count()).select_from(AttendanceMedia)) == 1


async def test_legacy_endpoint_does_not_mark_unverified_photo(staff_client, test_db_session, one_face):
    session, student = await seed(test_db_session)
    one_face(student.id)
    response = await staff_client.post("/api/v1/media-attendance/image", data={"session_id": session.id},
                                       files={"file": ("old.jpg", photo(None), "image/jpeg")})
    assert response.status_code == 200, response.text
    assert response.json()["attendance_marked_count"] == 0
    assert "Not marked" in response.json()["message"]
    assert await test_db_session.scalar(select(func.count()).select_from(AttendanceRecord)) == 0


# ---------------------------------------------------------------------------
# video


async def test_video_awaits_decision_then_override(staff_client, test_db_session, tmp_path, monkeypatch):
    from backend.app.services import media_attendance_service as mas

    started = []

    async def fake_process(job_id, sample_fps=2.0, session_factory=None):
        started.append(job_id)

    monkeypatch.setattr(mas.MediaAttendanceService, "process_video_background", fake_process)
    monkeypatch.setattr(mas, "UPLOAD_DIR", tmp_path)
    session, _ = await seed(test_db_session)
    video = make_video(tmp_path / "lecture.mp4").read_bytes()  # no capture metadata

    response = await staff_client.post("/api/v1/media-attendance/video", data={"session_id": session.id},
                                       files={"file": ("lecture.mp4", video, "video/mp4")})
    assert response.status_code == 202, response.text
    job = response.json()
    assert job["status"] == "AWAITING_VERIFICATION" and not started
    assert job["verification"]["verification"]["status"] == "METADATA_UNAVAILABLE"
    assert job["verification"]["needs_override"]

    duplicate = await staff_client.post("/api/v1/media-attendance/video", data={"session_id": session.id},
                                        files={"file": ("copy.mp4", video, "video/mp4")})
    assert duplicate.status_code == 409

    short = await staff_client.post(f"/api/v1/media-attendance/jobs/{job['id']}/override", json={"override_reason": "no"})
    assert short.status_code == 422
    done = await staff_client.post(f"/api/v1/media-attendance/jobs/{job['id']}/override",
                                   json={"override_reason": "Recorded in this lecture on the department camera"})
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "QUEUED" and started == [job["id"]]
    assert not done.json()["verification"]["needs_override"]
    audit = await test_db_session.scalar(select(AuditLog).where(AuditLog.action == "MEDIA_OVERRIDE"))
    assert audit.new_values["media"]["job_id"] == job["id"]


async def test_cancelled_video_can_be_uploaded_again(staff_client, test_db_session, tmp_path, monkeypatch):
    from backend.app.services import media_attendance_service as mas

    async def fake_process(job_id, sample_fps=2.0, session_factory=None):
        return None

    monkeypatch.setattr(mas.MediaAttendanceService, "process_video_background", fake_process)
    monkeypatch.setattr(mas, "UPLOAD_DIR", tmp_path)
    session, _ = await seed(test_db_session)
    video = make_video(tmp_path / "lecture.mp4").read_bytes()
    job = (await staff_client.post("/api/v1/media-attendance/video", data={"session_id": session.id},
                                   files={"file": ("lecture.mp4", video, "video/mp4")})).json()
    assert (await staff_client.delete(f"/api/v1/media-attendance/jobs/{job['id']}")).status_code == 204
    assert await test_db_session.scalar(select(func.count()).select_from(AttendanceMedia)) == 0
    assert await test_db_session.get(MediaProcessingJob, job["id"]) is None
    again = await staff_client.post("/api/v1/media-attendance/video", data={"session_id": session.id},
                                    files={"file": ("lecture.mp4", video, "video/mp4")})
    assert again.status_code == 202, again.text


# ---------------------------------------------------------------------------
# Teacher IDs and local lecture times


async def test_teacher_ids_and_login(staff_client, test_db_session, client):
    ids = []
    for n in (1, 2):
        response = await staff_client.post("/api/v1/auth/users", json={
            "username": f"teacher{n}", "email": f"teacher{n}@campus.edu", "password": "Teach1ng-pass",
            "full_name": f"Synthetic Teacher {n}", "role": "FACULTY", "designation": "Assistant Professor",
            "phone": "+91 98765 43210", "joined_on": "2026-06-15",
        })
        assert response.status_code == 201, response.text
        ids.append(response.json()["staff_code"])
    assert ids == ["TCH0001", "TCH0002"]
    student = await staff_client.post("/api/v1/auth/users", json={
        "username": "tch0099", "email": "s@campus.edu", "password": "Stud3nt-pass", "full_name": "Student", "role": "STUDENT"})
    assert student.status_code == 422
    login = await client.post("/api/v1/auth/login", json={"username_or_email": "tch0001", "password": "Teach1ng-pass"})
    assert login.status_code == 200, login.text
    assert login.json()["user"]["staff_code"] == "TCH0001"
    assert login.json()["user"]["designation"] == "Assistant Professor"
    teacher = await test_db_session.scalar(select(User).where(User.staff_code == "TCH0001"))
    await test_db_session.refresh(teacher)
    assert teacher.last_login_at is not None


async def test_admin_edits_teacher_profile_with_audit(staff_client, test_db_session):
    created = (await staff_client.post("/api/v1/auth/users", json={
        "username": "teacher9", "email": "t9@campus.edu", "password": "Teach1ng-pass",
        "full_name": "Synthetic Teacher", "role": "FACULTY"})).json()
    response = await staff_client.patch(f"/api/v1/auth/users/{created['id']}", json={
        "designation": "Associate Professor", "phone": "+91 90000 00000"})
    assert response.status_code == 200, response.text
    assert response.json()["designation"] == "Associate Professor"
    audit = await test_db_session.scalar(select(AuditLog).where(AuditLog.action == "UPDATE_PROFILE"))
    assert audit.new_values["designation"] == "Associate Professor"


async def test_late_uses_institution_local_time(staff_client, test_db_session, one_face):
    # Started 30 minutes ago in local time: confirmation is past the 10-minute grace period.
    session, student = await seed(test_db_session, start_offset_min=-30, length_min=60)
    one_face(student.id)
    body = await preview(staff_client, session, photo(local_now()))
    assert (await confirm(staff_client, session, student, body)).status_code == 200
    record = await test_db_session.scalar(select(AttendanceRecord))
    assert record.status == "LATE"
