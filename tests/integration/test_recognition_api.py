import io
from pathlib import Path
import cv2
import numpy as np
import pytest

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent.parent


@pytest.mark.asyncio
async def test_recognition_api_unauthorized(client):
    """Verifies that unauthenticated access to recognition endpoints is rejected."""
    resp = await client.get("/api/v1/recognition/thresholds")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_recognition_api_thresholds_endpoints(staff_client):
    # 1. Get current thresholds
    get_resp = await staff_client.get("/api/v1/recognition/thresholds")
    assert get_resp.status_code == 200
    data = get_resp.json()
    assert "known_threshold" in data
    assert "uncertain_threshold" in data
    assert "margin_threshold" in data

    # 2. Update thresholds
    update_payload = {
        "known_threshold": 0.62,
        "uncertain_threshold": 0.42,
        "margin_threshold": 0.06,
    }
    put_resp = await staff_client.put("/api/v1/recognition/thresholds", json=update_payload)
    assert put_resp.status_code == 200
    assert put_resp.json()["known_threshold"] == 0.62


@pytest.mark.face_photo
@pytest.mark.asyncio
async def test_recognition_api_process_image(staff_client):
    test_img_path = WORKSPACE_ROOT / "tests" / "fixtures" / "synthetic_face_front.jpg"
    if not test_img_path.exists():
        pytest.skip("Test image not found")

    with open(test_img_path, "rb") as f:
        img_bytes = f.read()

    files = {"file": ("synthetic_face_front.jpg", img_bytes, "image/jpeg")}
    resp = await staff_client.post("/api/v1/recognition/process?top_k=3", files=files)
    assert resp.status_code == 200
    res_data = resp.json()

    assert res_data["total_faces_detected"] >= 1
    assert len(res_data["faces"]) >= 1
    assert "latency_breakdown_ms" in res_data
    assert res_data["latency_breakdown_ms"]["total_pipeline_ms"] > 0

    face = res_data["faces"][0]
    assert face["decision"] in ["KNOWN", "UNKNOWN", "UNCERTAIN"]
    assert len(face["bbox"]) == 5  # [x1, y1, x2, y2, score]


@pytest.mark.asyncio
async def test_recognition_api_sync_gallery(staff_client):
    resp = await staff_client.post("/api/v1/recognition/sync-gallery")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "success"
    assert "synced_templates_count" in data


@pytest.mark.face_photo
@pytest.mark.asyncio
async def test_recognition_api_tracked_stream_and_reset(staff_client, test_db_session):
    from datetime import date, time
    from backend.app.models.entities import AttendanceSession
    test_db_session.add(AttendanceSession(id="stream_test_sess", session_code="STREAM-TEST", class_name="STREAM", subject="CV", room="Laptop", scheduled_date=date.today(), start_time=time(0), end_time=time(23,59), status="ACTIVE"))
    await test_db_session.commit()
    test_img_path = WORKSPACE_ROOT / "tests" / "fixtures" / "synthetic_face_front.jpg"
    if not test_img_path.exists():
        pytest.skip("Test image not found")

    with open(test_img_path, "rb") as f:
        img_bytes = f.read()

    # Call with session_id and camera_id to engage ByteFaceTracker and TrackIdentityCache
    files = {"file": ("synthetic_face_front.jpg", img_bytes, "image/jpeg")}
    url = "/api/v1/recognition/process?top_k=3&session_id=stream_test_sess&camera_id=cam_01"
    resp = await staff_client.post(url, files=files)
    assert resp.status_code == 200
    res_data = resp.json()
    assert res_data["total_faces_detected"] >= 1
    assert "latency_breakdown_ms" in res_data
    assert "tracking_ms" in res_data["latency_breakdown_ms"]
    assert "arcface_calls" in res_data["latency_breakdown_ms"]

    face = res_data["faces"][0]
    assert face["track_id"] is not None
    assert face["status"] in ["VERIFIED", "VERIFYING", "UNKNOWN", "QUALITY_REJECTED"]

    # Test stream reset endpoint
    reset_resp = await staff_client.post("/api/v1/recognition/stream/reset?session_id=stream_test_sess&camera_id=cam_01")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["status"] == "success"
    assert reset_resp.json()["reset"] is True



@pytest.mark.asyncio
@pytest.mark.parametrize(("content", "media_type", "status"), [
    (b"", "image/png", 400),
    (b"Synthetic plain text", "text/plain", 415),
])
async def test_recognition_rejects_unsupported_uploads_before_inference(staff_client, monkeypatch, content, media_type, status):
    from unittest.mock import AsyncMock
    from backend.app.services.recognition_service import RecognitionService

    inference = AsyncMock()
    monkeypatch.setattr(RecognitionService, "process_image_bytes", inference)

    response = await staff_client.post("/api/v1/recognition/process", files={"file": ("fixture", content, media_type)})

    assert response.status_code == status
    inference.assert_not_awaited()


@pytest.mark.asyncio
async def test_recognition_serializes_a_blank_frame_with_no_detected_faces(staff_client, monkeypatch):
    from io import BytesIO
    from unittest.mock import AsyncMock

    from PIL import Image
    from backend.app.schemas.recognition import RecognitionResponse
    from backend.app.services.recognition_service import RecognitionService

    frame = BytesIO()
    Image.new("RGB", (64, 64)).save(frame, format="PNG")
    inference = AsyncMock(return_value=RecognitionResponse(
        total_faces_detected=0, faces=[], latency_breakdown_ms={}, thresholds_applied={}, index_student_count=0,
    ))
    monkeypatch.setattr(RecognitionService, "process_image_bytes", inference)
    response = await staff_client.post("/api/v1/recognition/process", params={"top_k": 2}, files={
        "file": ("blank.png", frame.getvalue(), "image/png"),
    })

    assert response.status_code == 200
    assert response.json()["total_faces_detected"] == 0
    assert response.json()["faces"] == []
    assert inference.await_args.kwargs["top_k"] == 2
    assert inference.await_args.kwargs["image_bytes"] == frame.getvalue()
