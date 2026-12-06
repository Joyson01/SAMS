import secrets

import pytest

from backend.app.core.config import Settings


def test_settings_default_values():
    settings = Settings()
    assert ("AttedDEL" in settings.PROJECT_NAME or "SAMS" in settings.PROJECT_NAME)
    assert settings.API_V1_STR == "/api/v1"
    assert settings.ACCESS_TOKEN_EXPIRE_MINUTES > 0
    assert len(settings.BACKEND_CORS_ORIGINS) > 0


def test_settings_env_override():
    settings = Settings(PROJECT_NAME="Custom SAMS Test", DEBUG=False)
    assert settings.PROJECT_NAME == "Custom SAMS Test"
    assert settings.DEBUG is False



def test_production_name_is_normalized_before_secret_validation(monkeypatch):
    import pytest
    from pydantic import ValidationError

    monkeypatch.delenv("DEBUG", raising=False)
    with pytest.raises(ValidationError, match="unique SECRET_KEY"):
        Settings(_env_file=None, ENVIRONMENT=" Production ", SECRET_KEY="development-only-change-me-before-deploying")
    config = Settings(_env_file=None, ENVIRONMENT=" PROD ", SECRET_KEY=secrets.token_urlsafe(48))
    assert config.ENVIRONMENT == "production"
    assert config.DEBUG is False


@pytest.mark.parametrize("options", [
    {"DEBUG": True},
    {"AUTH_BYPASS": True},
    {"BACKEND_CORS_ORIGINS": ["*"]},
    {"BACKEND_CORS_ORIGINS": ["http://sams.example.org"]},
    {"BACKEND_CORS_ORIGINS": ["https://sams.example.org", "https://other.example.org"]},
])
def test_production_refuses_unsafe_config(options):
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production", SECRET_KEY=secrets.token_urlsafe(48), **options)


def test_production_allows_configured_https_origin(monkeypatch):
    monkeypatch.setenv("BACKEND_CORS_ORIGINS", "https://sams.example.org")
    config = Settings(ENVIRONMENT="production", SECRET_KEY=secrets.token_urlsafe(48))
    assert config.BACKEND_CORS_ORIGINS == ["https://sams.example.org"]
    assert config.LOG_FORMAT == "json"
