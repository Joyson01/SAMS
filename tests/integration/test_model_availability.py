import pytest
from backend.app.services import recognition_service as rec

@pytest.mark.asyncio
async def test_health_reports_unavailable_models(client, monkeypatch):
    monkeypatch.setattr(rec, '_pipeline_instance', None)
    response = await client.get('/api/v1/health')
    assert response.status_code == 200
    assert response.json()['ai']['status'] == 'unavailable'
    assert response.json()['ai']['message'] == 'AI engine unavailable'


@pytest.mark.asyncio
async def test_video_sessions_share_models_but_keep_distinct_trackers(monkeypatch):
    from types import SimpleNamespace

    from backend.app.api.v1 import stream

    detector = object()
    embedder = object()
    started = []

    def start_detector(**settings):
        started.append(settings)
        return detector

    async def no_gallery(_db):
        return 0

    monkeypatch.setattr(stream, "_stream_detector", None)
    monkeypatch.setattr(stream, "_video_pipelines", {})
    monkeypatch.setattr(stream, "SCRFDFaceDetector", start_detector)
    monkeypatch.setattr(stream, "get_pipeline", lambda: SimpleNamespace(
        embedder=embedder, matcher=SimpleNamespace(templates=[]),
    ))
    monkeypatch.setattr(stream.RecognitionService, "sync_gallery_from_db", no_gallery)

    first = await stream.get_or_create_video_pipeline("fixture-1")
    second = await stream.get_or_create_video_pipeline("fixture-2")
    assert started == [{"det_size": (320, 320), "det_thresh": 0.50}]
    assert first.detector is second.detector is detector
    assert first.embedder is second.embedder is embedder
    assert first.tracker is not second.tracker


@pytest.mark.asyncio
async def test_recognition_probe_rejects_invalid_image_before_loading_models(staff_client):
    response = await staff_client.post(
        "/api/v1/recognition/analyze-frame",
        files={"file": ("fixture.jpg", b"synthetic invalid image", "image/jpeg")},
    )
    assert response.status_code == 422
