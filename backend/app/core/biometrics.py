"""Authenticated encryption for the JSON column used by both database dialects."""
import json
import os
import tempfile
from pathlib import Path

from cryptography.fernet import Fernet
from sqlalchemy import JSON
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.types import TypeDecorator

from backend.app.core.config import settings


def cipher() -> Fernet:
    if settings.BIOMETRIC_KEY:
        return Fernet(settings.BIOMETRIC_KEY.encode())
    if settings.ENVIRONMENT not in {"development", "testing"}:
        raise RuntimeError("Configure BIOMETRIC_KEY for encrypted enrollment.")
    # Local-only key; atomic publication avoids overwriting a concurrently created key.
    directory = Path(settings.BIOMETRIC_LOCAL_KEY_FILE).parent
    directory.mkdir(parents=True, exist_ok=True)
    path = Path(settings.BIOMETRIC_LOCAL_KEY_FILE)
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=directory) as key_file:
            key_file.write(Fernet.generate_key())
            key_file.flush()
            try:
                os.link(key_file.name, path)
            except FileExistsError:
                pass
    return Fernet(path.read_bytes())


def decrypt_template(value):
    if isinstance(value, list):  # Legacy rows remain readable during the backfill.
        return value
    if not isinstance(value, dict) or value.get("v") != 1:
        raise ValueError("Unsupported biometric template format.")
    return json.loads(cipher().decrypt(value["ciphertext"].encode()))


class EncryptedTemplate(TypeDecorator):
    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        return dialect.type_descriptor(JSONB() if dialect.name == "postgresql" else JSON())

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        encoded = json.dumps(value, separators=(",", ":"), allow_nan=False).encode()
        return {"v": 1, "ciphertext": cipher().encrypt(encoded).decode()}

    def process_result_value(self, value, dialect):
        return decrypt_template(value) if value is not None else None
