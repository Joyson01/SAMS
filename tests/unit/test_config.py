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
    config = Settings(_env_file=None, ENVIRONMENT=" PROD ", SECRET_KEY="x" * 48)
    assert config.ENVIRONMENT == "production"
    assert config.DEBUG is False
