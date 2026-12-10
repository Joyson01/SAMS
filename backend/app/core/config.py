import os
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from typing import Any, List, Optional, Union
from urllib.parse import urlsplit
from pydantic import ValidationInfo, Field
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "SAMS — Smart Attendance Management System"
    APP_NAME: str = "SAMS — Smart Attendance Management System"
    VERSION: str = "1.1.0"
    API_V1_STR: str = "/api/v1"
    # Interactive OpenAPI docs. Unset: enabled outside production, disabled in production.
    ENABLE_API_DOCS: Optional[bool] = None

    @property
    def api_docs_enabled(self) -> bool:
        if self.ENABLE_API_DOCS is not None:
            return self.ENABLE_API_DOCS
        return self.ENVIRONMENT.lower() not in {"prod", "production"}
    ENVIRONMENT: str = "development"
    INSTITUTION_TIMEZONE: str = "Asia/Kolkata"

    @field_validator("INSTITUTION_TIMEZONE")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Use an IANA timezone such as Asia/Kolkata.") from exc
        return value

    DEBUG: bool = False
    AUTH_BYPASS: bool = False
    BIOMETRIC_KEY: str = ""
    BIOMETRIC_LOCAL_KEY_FILE: str = "./data/.biometric.key"
    BOOTSTRAP_TOKEN: str = ""
    TRUSTED_CLOUDFLARE_PROXY_IPS: str = ""
    ENROLLMENT_REQUIRED_POSES: str = "FRONT,LEFT_15,RIGHT_15,TILT_UP,TILT_DOWN,ROLL_RIGHT,BACKUP_FRONT"

    @field_validator("ENVIRONMENT")
    @classmethod
    def normalize_environment(cls, value: str) -> str:
        # All production-only safeguards must agree on the environment name.
        value = value.strip()
        return "production" if value.lower() in {"production", "prod"} else value

    @field_validator("DEBUG", mode="before")
    @classmethod
    def parse_debug_flag(cls, v: Any) -> bool:
        if isinstance(v, bool):
            return v
        if isinstance(v, str):
            v_lower = v.strip().lower()
            if v_lower in ("true", "1", "t", "yes", "y", "debug", "dev", "development"):
                return True
            if v_lower in ("false", "0", "f", "no", "n", "release", "prod", "production"):
                return False
        return v

    # Database Settings
    DATABASE_URL: str = "sqlite+aiosqlite:///./data/sams_dev.db"
    DATABASE_SYNC_URL: str = ""
    DATABASE_FALLBACK_SQLITE: bool = True
    SQLITE_FALLBACK_URL: str = "sqlite+aiosqlite:///./data/sams_dev.db"

    # Security & Tokens. Set SECRET_KEY to a unique random value in every deployment.
    SECRET_KEY: str = "development-only-change-me-before-deploying"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 8
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    @field_validator("SECRET_KEY")
    @classmethod
    def validate_secret_key(cls, value: str, info: ValidationInfo) -> str:
        if len(value) < 32:
            raise ValueError("SECRET_KEY must contain at least 32 characters.")
        if value == "development-only-change-me-before-deploying" and str(info.data.get("ENVIRONMENT", "development")).lower() in {"production", "prod"}:
            raise ValueError("Set a unique SECRET_KEY before running in production.")
        return value

    # CORS
    BACKEND_CORS_ORIGINS: Union[List[str], str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "http://0.0.0.0:5173",
    ]

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, v: Any) -> List[str]:
        if isinstance(v, str):
            v_str = v.strip()
            if not v_str:
                return []
            if v_str.startswith("[") and v_str.endswith("]"):
                import json
                try:
                    parsed = json.loads(v_str)
                    if isinstance(parsed, list):
                        return [str(x).strip() for x in parsed if str(x).strip()]
                except Exception:
                    pass
            return [origin.strip() for origin in v_str.split(",") if origin.strip()]
        if isinstance(v, list):
            return [str(origin).strip() for origin in v if str(origin).strip()]
        return []

    # Logging
    LOG_LEVEL: str = "INFO"
    LOG_FORMAT: str = "text"

    # Model Configuration
    MODEL_STORAGE_DIR: str = "./ai_engine/models"
    ENROLLMENT_IMAGE_DIR: str = "./data/enrollment_images"
    KNOWN_THRESHOLD: float = 0.65
    REVIEW_THRESHOLD: float = 0.55
    FACE_MATCH_THRESHOLD: float = 0.65
    MIN_FACE_SIZE: int = 40

    # WhatsCat / class space attachment limit. Files are stored in the database, so keep it modest;
    # nginx allows 25 MB request bodies, so values above 24 also need nginx changes.
    CHAT_ATTACHMENT_MAX_MB: int = Field(10, ge=1, le=24)
    # Attendance media capture-time check: allowed minutes before the start and after the end.
    MEDIA_TIME_TOLERANCE_MINUTES: int = Field(5, ge=0, le=120)
    # Roles allowed to use photos/videos whose capture time does not match (with a written reason).
    MEDIA_OVERRIDE_ROLES: str = "ADMIN,FACULTY,OPERATOR"
    # dHash bit distance at or below which two photos count as near-duplicates.
    MEDIA_NEAR_DUPLICATE_BITS: int = Field(6, ge=0, le=20)
    PHOTO_DET_SIZE: int = Field(1280, ge=640, le=2048)
    PHOTO_TILE_SIZE: int = Field(640, ge=320, le=2048)
    # Network input for each tile. Equal to PHOTO_TILE_SIZE runs tiles at native resolution.
    PHOTO_TILE_DET_SIZE: int = Field(640, ge=320, le=2048)
    PHOTO_TILE_OVERLAP: float = Field(0.20, ge=0, lt=0.5)
    PHOTO_MARGIN: float = Field(0.05, ge=0, le=1)
    FACE_RECOGNITION_THRESHOLD: float = Field(0.58, ge=0.4, le=1)
    UNCERTAIN_LOWER_THRESHOLD: float = Field(0.40, ge=0, le=0.58)

    # Real-Time Video & Streaming Pipeline Performance Knobs
    RECOGNITION_FPS: float = 5.0
    RECOGNITION_WIDTH: int = 640
    RECOGNITION_HEIGHT: int = 360
    JPEG_QUALITY: int = 80
    MAX_CAMERAS: int = 16
    MAX_WORKERS: int = 4
    FRAME_QUEUE_SIZE: int = 2
    CACHE_TTL_SECONDS: float = 30.0
    ONNX_THREADS: int = 4
    AI_PROVIDER: str = "CPUExecutionProvider"

    @model_validator(mode="after")
    def validate_production_settings(self):
        if self.ENVIRONMENT != "production":
            return self
        if self.DEBUG or self.AUTH_BYPASS:
            raise ValueError("DEBUG and AUTH_BYPASS must be disabled in production.")
        if len(set(self.SECRET_KEY)) < 12:
            raise ValueError("Set a unique SECRET_KEY generated from random bytes in production.")
        if "DATABASE_URL" not in self.model_fields_set:
            raise ValueError("Set DATABASE_URL explicitly in production.")
        self.LOG_FORMAT = "json"
        if "BACKEND_CORS_ORIGINS" not in self.model_fields_set:
            self.BACKEND_CORS_ORIGINS = []
        if len(self.BACKEND_CORS_ORIGINS) > 1:
            raise ValueError("Configure at most one HTTPS origin in BACKEND_CORS_ORIGINS in production.")
        for origin in self.BACKEND_CORS_ORIGINS:
            url = urlsplit(origin)
            if (
                url.scheme != "https" or not url.hostname or url.username is not None
                or "*" in url.netloc or url.path or url.query or url.fragment
            ):
                raise ValueError("BACKEND_CORS_ORIGINS must contain a single HTTPS origin without a path.")
        return self

    model_config = SettingsConfigDict(
        env_file=None if os.getenv("ENVIRONMENT") == "testing" else ".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="allow",
    )


settings = Settings()
