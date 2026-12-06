import pytest
from backend.app.core.config import settings


@pytest.mark.asyncio
async def test_root_endpoint(client):
    response = await client.get("/")
    assert response.status_code == 200
    data = response.json()
    assert ("AttedDEL" in data["name"] or "SAMS" in data["name"])
    assert data["version"] == settings.VERSION
    assert "/api/v1/health" in data["health_url"]


@pytest.mark.asyncio
async def test_top_level_health_endpoint(client):
    response = await client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] in ["healthy", "degraded"]
    assert "database" in data
    assert "status" in data["database"]


@pytest.mark.asyncio
async def test_api_v1_health_endpoint(client):
    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] in ["healthy", "degraded"]
    assert "database" in data
    assert "system_info" in data
    assert data["database"]["status"] in ["connected", "disconnected"]


@pytest.mark.asyncio
async def test_api_v1_ping_endpoint(client):
    response = await client.get("/api/v1/ping")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["message"] == "pong"



@pytest.mark.asyncio
async def test_health_returns_public_database_failure_message(client, monkeypatch):
    from backend.app.api.v1 import health

    async def unavailable(*, allow_fallback):
        assert not allow_fallback
        return False, "internal-driver-diagnostic", 2.0

    monkeypatch.setattr(health, "check_database_connection", unavailable)
    for path in ("/health", "/api/v1/health"):
        response = await client.get(path)
        assert response.status_code == 503
        assert response.headers["Cache-Control"] == "no-store"
        database = response.json()["database"]
        assert database["status"] == "disconnected"
        assert database["error"] == "Database connection unavailable."

@pytest.mark.asyncio
async def test_production_html_response_headers(client, monkeypatch):
    from backend.app.core.config import settings
    monkeypatch.setattr(settings, 'ENVIRONMENT', 'production')
    response = await client.get('/api/v1/docs')
    assert response.status_code == 200
    assert response.headers['X-Content-Type-Options'] == 'nosniff'
    assert "frame-ancestors 'self'" in response.headers['Content-Security-Policy']
    assert response.headers['Strict-Transport-Security'] == 'max-age=31536000'
    api_response = await client.get('/api/v1/ping')
    assert api_response.headers['Strict-Transport-Security'] == 'max-age=31536000'
