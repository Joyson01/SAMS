"""Encrypt existing gallery rows and retire the old NumPy cache during a maintenance window."""
import argparse
import asyncio
import json
import os
import tempfile
from pathlib import Path

from sqlalchemy import JSON, select, type_coerce, update

from backend.app.core.biometrics import cipher, decrypt_template
from backend.app.database.session import AsyncSessionLocal
from backend.app.models.entities import FaceProfile


async def encrypt_rows(db, apply=False):
    raw = type_coerce(FaceProfile.embedding_data, JSON)
    after = ""
    count = 0
    while True:
        query = select(FaceProfile.id, raw).where(FaceProfile.id > after).order_by(FaceProfile.id).limit(100)
        rows = (await db.execute(query.with_for_update() if apply else query)).all()
        if not rows:
            break
        for identifier, value in rows:
            if isinstance(value, list):
                count += 1
                if apply:
                    await db.execute(update(FaceProfile).where(FaceProfile.id == identifier)
                                     .values(embedding_data=value))
            elif apply:
                decrypt_template(value)  # Detect a mismatched key before committing.
        after = rows[-1][0]
    return count


def archive_cache(path):
    """Replace an obsolete cache with authenticated ciphertext without deserializing pickle."""
    if not path.exists():
        return False
    marker = b"ATENDEL-ARCHIVE-1\n"
    original = path.read_bytes()
    if original.startswith(marker):
        cipher().decrypt(original[len(marker):])
        return False
    encrypted = cipher().encrypt(original)
    if cipher().decrypt(encrypted) != original:
        raise RuntimeError("Cache encryption verification failed.")
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
        temporary = Path(output.name)
        try:
            output.write(marker + encrypted)
            output.flush()
            os.fsync(output.fileno())
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
    return True


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write encrypted values. The default only counts legacy rows.")
    args = parser.parse_args()
    cache = Path(__file__).resolve().parents[1] / "embeddings" / "student_embeddings.npy"
    async with AsyncSessionLocal() as db:
        count = await encrypt_rows(db, args.apply)
        if args.apply:
            await db.commit()
    archived = archive_cache(cache) if args.apply else False
    print(json.dumps({"legacy_rows": count, "applied": args.apply, "cache_present": cache.exists(), "cache_archived": archived}))


if __name__ == "__main__":
    asyncio.run(main())
