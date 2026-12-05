import asyncio
import platform
import time
import sys
from datetime import datetime, timezone
from typing import Dict
from fastapi import APIRouter, Response, status

from backend.app.core.config import settings
from backend.app.database.session import check_database_connection
from backend.app.schemas.health import DatabaseHealth, ServiceHealthResponse

router = APIRouter(tags=["Health & System"])


@router.get(
    "/health",
    response_model=ServiceHealthResponse,
    responses={503: {"model": ServiceHealthResponse, "description": "Database unavailable"}},
    summary="System and Database Health Check",
    description="Returns current system status, environment configuration, and database connection latency.",
)
async def get_health_status(response: Response) -> ServiceHealthResponse:
    response.headers["Cache-Control"] = "no-store"
    started = time.perf_counter()
    try:
        db_connected, db_info, latency_ms = await asyncio.wait_for(
            check_database_connection(allow_fallback=False), timeout=2.0,
        )
    except asyncio.TimeoutError:
        db_connected, db_info = False, "unknown"
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
    if not db_connected:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    db_health = DatabaseHealth(
        status="connected" if db_connected else "disconnected",
        db_type=db_info if db_connected else "unknown",
        latency_ms=latency_ms,
        error=None if db_connected else "Database connection unavailable.",
    )

    from backend.app.services.recognition_service import _pipeline_instance
    pipeline = _pipeline_instance
    ai = {"status": "ready" if pipeline else "unavailable",
          "message": "AI models loaded" if pipeline else "AI engine unavailable",
          "gallery_size": pipeline.matcher.total_students if pipeline else 0,
          "providers": pipeline.embedder.session.get_providers() if pipeline else []}
    overall_status = "healthy" if db_connected and pipeline else "degraded"

    return ServiceHealthResponse(
        status=overall_status,
        service_name=settings.PROJECT_NAME,
        version=settings.VERSION,
        environment=settings.ENVIRONMENT,
        timestamp=datetime.now(timezone.utc),
        database=db_health,
        ai=ai,
        system_info={
            "python_version": sys.version.split()[0],
            "os": platform.system(),
            "platform": platform.platform(),
            "debug": settings.DEBUG,
        },
    )


@router.get("/ping", summary="Quick Liveness Probe")
async def ping() -> Dict[str, str]:
    return {"status": "ok", "message": "pong"}
