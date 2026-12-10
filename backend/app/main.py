import asyncio
import sys
import time
import uuid
from contextlib import asynccontextmanager
import re
from pathlib import Path

# Ensure project root is in sys.path when executed directly
_ROOT = Path(__file__).resolve().parent.parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, FileResponse
from fastapi.staticfiles import StaticFiles

from backend.app.api.v1.router import api_router
from backend.app.core.config import settings
from backend.app.core.client_ip import request_client_ip
from backend.app.core.exceptions import SAMSException
from backend.app.core.logging import logger, setup_logging
from backend.app.core.security import require_roles
from backend.app.core.rate_limit import RequestRateLimit
from backend.app.database.session import check_database_connection, init_db_schema
from backend.app.services.audit_service import audit_client, audit_request, client_metadata


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    setup_logging()
    logger.info(f"Starting {settings.PROJECT_NAME} v{settings.VERSION} [{settings.ENVIRONMENT}]")

    # Preload the shared recognition models before accepting requests.
    logger.info("Initializing InsightFace buffalo_l engine for Media & Real-time Attendance...")
    try:
        from backend.app.services.recognition_service import get_pipeline
        await asyncio.to_thread(get_pipeline)
        logger.info("InsightFace engine ready.")
    except Exception as exc:
        logger.error("AI engine unavailable (%s). Run python -m scripts.check_models", type(exc).__name__)

    # Verify DB connectivity & initialize development schema if needed
    db_connected, db_info, latency = await check_database_connection()
    if db_connected:
        logger.info(f"Connected to database ({db_info}) in {latency}ms")
        try:
            await init_db_schema()
            from scripts.create_admin import seed_development_admin
            await seed_development_admin()
        except Exception as e:
            logger.warning("Auto-schema init skipped or deferred (%s)", type(e).__name__)

        # Pre-warm FaceRecognitionPipeline and vectorize in-memory gallery at startup (eliminates first-frame lag)
        try:
            from backend.app.database.session import AsyncSessionLocal
            from backend.app.services.recognition_service import RecognitionService
            async with AsyncSessionLocal() as db:
                gallery_cnt = await RecognitionService.sync_gallery_from_db(db)
            logger.info(f"FaceRecognitionPipeline pre-warmed with {gallery_cnt} gallery template(s).")
        except Exception as pipe_err:
            logger.warning("Pipeline pre-warm unavailable (%s)", type(pipe_err).__name__)
    else:
        logger.warning("Database connection offline at startup")

    if db_connected and settings.ENVIRONMENT.lower() in {"production", "prod"}:
        from sqlalchemy import select
        from backend.app.models.entities import User
        from backend.app.core.security import verify_password
        from backend.app.database.session import AsyncSessionLocal
        async with AsyncSessionLocal() as db:
            admin = await db.scalar(select(User).where(User.username == "admin", User.is_active.is_(True)))
            if admin and verify_password("Admin@12345", admin.password_hash):
                raise RuntimeError("Change the default development administrator password before production use.")

    yield

    # Shutdown
    logger.info("Application shutting down...")


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    openapi_url=f"{settings.API_V1_STR}/openapi.json" if settings.api_docs_enabled else None,
    docs_url=f"{settings.API_V1_STR}/docs" if settings.api_docs_enabled else None,
    redoc_url=f"{settings.API_V1_STR}/redoc" if settings.api_docs_enabled else None,
    lifespan=lifespan,
)

app.add_middleware(
    RequestRateLimit,
    api_prefix=settings.API_V1_STR,
    enable_rate_limits=settings.ENVIRONMENT.lower() in {"prod", "production"},
)

# Configure CORS Middleware (allowing LAN mobile browsers and desktop clients)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)


def set_production_headers(response: Response) -> None:
    if settings.ENVIRONMENT != "production":
        return
    response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if response.headers.get("content-type", "").startswith("text/html"):
        response.headers.setdefault("Content-Security-Policy", "frame-ancestors 'self'; base-uri 'self'; object-src 'none'")


# Request Telemetry & Logging Middleware
@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    req_id = uuid.uuid4().hex[:8]
    request.state.request_id = req_id
    start_time = time.perf_counter()
    context = audit_client.set(client_metadata(request_client_ip(request.scope), request.headers.get("user-agent")))

    request_context = audit_request.set((req_id, request.method, request.scope))

    try:
        response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Process-Time-Ms"] = str(elapsed_ms)

        set_production_headers(response)

        # Skip noisy high-frequency frame polling logs
        if not request.url.path.endswith("/frame") and not request.url.path.endswith("/preview"):
            route = getattr(request.scope.get("route"), "path", "unmatched")
            logger.info(
                "[%s] %s %s -> %s (%sms)", req_id, request.method, route, response.status_code, elapsed_ms,
                extra={"sams_request": {
                    "id": req_id, "method": request.method, "route": route,
                    "status": response.status_code, "duration_ms": elapsed_ms,
                }},
            )
        return response
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)
        route = getattr(request.scope.get("route"), "path", "unmatched")
        logger.error(
            "[%s] Unhandled %s on %s %s (%sms)", req_id, type(exc).__name__, request.method, route, elapsed_ms,
            extra={"sams_request": {
                "id": req_id, "method": request.method, "route": route,
                "status": status.HTTP_500_INTERNAL_SERVER_ERROR, "duration_ms": elapsed_ms,
            }},
        )
        response = JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected server error occurred. Please try again or check backend logs.",
                    "details": [{"request_id": req_id}],
                },
            },
            headers={"X-Request-ID": req_id, "X-Process-Time-Ms": str(elapsed_ms)},
        )
        set_production_headers(response)
        return response

    finally:
        audit_request.reset(request_context)
        audit_client.reset(context)


# Global Exception Handlers
@app.exception_handler(SAMSException)
async def sams_exception_handler(request: Request, exc: SAMSException):
    req_id = getattr(request.state, "request_id", uuid.uuid4().hex[:8])
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "detail": exc.message,
            "error": {
                "code": exc.error_code,
                "message": exc.message,
                "details": exc.details if isinstance(exc.details, (list, dict)) else [str(exc.details)],
            },
        },
        headers={"X-Request-ID": req_id},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    req_id = getattr(request.state, "request_id", uuid.uuid4().hex[:8])
    formatted_errors = []
    for err in exc.errors():
        loc_str = " -> ".join(str(l) for l in err.get("loc", []) if l not in ["body", "query", "path"])
        msg = err.get("msg", "Invalid value")
        formatted_errors.append({"field": loc_str or "payload", "message": msg, "type": err.get("type")})

    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "success": False,
            "detail": "The request payload failed input validation.",
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "The request payload failed input validation.",
                "details": formatted_errors,
            },
        },
        headers={"X-Request-ID": req_id},
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    req_id = getattr(request.state, "request_id", uuid.uuid4().hex[:8])
    if isinstance(exc.detail, dict) and "error_code" in exc.detail:
        err_code = exc.detail.get("error_code", f"HTTP_{exc.status_code}")
        msg = exc.detail.get("message", str(exc.detail))
        details = exc.detail.get("details", [])
    elif isinstance(exc.detail, dict):
        err_code = exc.detail.get("code", f"HTTP_{exc.status_code}")
        msg = exc.detail.get("message", exc.detail.get("detail", str(exc.detail)))
        details = exc.detail.get("details", [])
    else:
        err_code = f"HTTP_{exc.status_code}"
        msg = str(exc.detail)
        details = []

    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "detail": msg,
            "error": {
                "code": err_code,
                "message": msg,
                "details": details if isinstance(details, list) else [details],
            },
        },
        headers={**(exc.headers or {}), "X-Request-ID": req_id},
    )


@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    req_id = getattr(request.state, "request_id", uuid.uuid4().hex[:8])
    route = getattr(request.scope.get("route"), "path", "unmatched")
    logger.error("[%s] Unexpected %s on %s %s", req_id, type(exc).__name__, request.method, route)
    response = JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "success": False,
            "detail": "An unexpected server error occurred. Please try again.",
            "error": {
                "code": "INTERNAL_SERVER_ERROR",
                "message": "An unexpected server error occurred. Please try again.",
                "details": [{"request_id": req_id}],
            },
        },
        headers={"X-Request-ID": req_id},
    )
    set_production_headers(response)
    return response


# Include API v1 Router and /api alias
app.include_router(api_router, prefix=settings.API_V1_STR)
if settings.API_V1_STR != "/api":
    app.include_router(api_router, prefix="/api")

# Prepare private media directories
_ROOT = Path(__file__).resolve().parent.parent.parent
_OUTPUTS_DIR = _ROOT / "outputs"
_UPLOADS_DIR = _ROOT / "data" / "uploads"
_PROCESSED_DIR = _ROOT / "data" / "uploads" / "media"

_OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
_PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

@app.get(
    "/outputs/{filename}",
    dependencies=[Depends(require_roles("ADMIN", "FACULTY", "OPERATOR"))],
    include_in_schema=False,
)
def get_processed_output(filename: str):
    path = (_OUTPUTS_DIR / filename).resolve()
    if path.parent != _OUTPUTS_DIR.resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail="Output file not found.")
    return FileResponse(path, headers={"Cache-Control": "private, no-store"})


@app.get("/uploads/{path:path}", include_in_schema=False)
@app.get("/processed/{path:path}", include_in_schema=False)
def reject_legacy_media_path(path: str):
    raise HTTPException(status_code=404, detail="Media file not found.")

class FrontendAssets(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        # Vite includes a content hash in generated asset filenames.
        if response.status_code in (200, 304) and re.search(r"-[A-Za-z0-9_-]{8}\.[^/]+$", path):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


# Mount Production Frontend Dist if Available
_FRONTEND_DIST = _ROOT / "frontend" / "dist"
if _FRONTEND_DIST.exists() and (_FRONTEND_DIST / "index.html").exists():
    _ASSETS_DIR = _FRONTEND_DIST / "assets"
    if _ASSETS_DIR.exists():
        static_assets = FrontendAssets(directory=str(_ASSETS_DIR))
        app.mount("/assets", GZipMiddleware(static_assets, minimum_size=1024, compresslevel=4), name="frontend-assets")


@app.get("/", tags=["Root"])
async def root(request: Request):
    accept = request.headers.get("accept", "")
    if "text/html" in accept and (_FRONTEND_DIST / "index.html").is_file():
        return FileResponse(str(_FRONTEND_DIST / "index.html"))
    return {
        "name": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "environment": settings.ENVIRONMENT,
        "docs_url": f"{settings.API_V1_STR}/docs" if settings.api_docs_enabled else None,
        "health_url": f"{settings.API_V1_STR}/health",
    }


@app.get("/docs", include_in_schema=False)
async def redirect_docs():
    return RedirectResponse(url=f"{settings.API_V1_STR}/docs")


@app.get("/redoc", include_in_schema=False)
async def redirect_redoc():
    return RedirectResponse(url=f"{settings.API_V1_STR}/redoc")


@app.get("/openapi.json", include_in_schema=False)
async def redirect_openapi():
    return RedirectResponse(url=f"{settings.API_V1_STR}/openapi.json")


@app.get("/health", tags=["Root"])
async def root_health(response: Response):
    """Top-level health check endpoint redirecting to v1 health logic."""
    from backend.app.api.v1.health import get_health_status
    return await get_health_status(response)


# Production Single Page Application (SPA) Client-Side Route Fallback
if _FRONTEND_DIST.exists() and (_FRONTEND_DIST / "index.html").exists():
    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa_frontend(full_path: str):
        if full_path.startswith(("api", "outputs", "uploads", "processed", "health", "docs", "redoc", "openapi.json")):
            raise HTTPException(status_code=404, detail="Endpoint not found")
        target_file = (_FRONTEND_DIST / full_path).resolve()
        if not target_file.is_relative_to(_FRONTEND_DIST.resolve()):
            raise HTTPException(status_code=404, detail="Endpoint not found")
        if target_file.is_file():
            return FileResponse(str(target_file))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.app.main:app", host="0.0.0.0", port=8000, reload=True)
