"""Rehearse the recent SAMS migrations on an empty, disposable database.

Run without arguments for a temporary SQLite database. For PostgreSQL, supply
an explicit async DATABASE_URL for an empty scratch database and pass --postgres.
The PostgreSQL scratch database retains the synthetic subject for inspection.
"""
import argparse
import asyncio
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from sqlalchemy import inspect, insert, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

ROOT = Path(__file__).resolve().parents[1]
PRE_GROUPS = "20261201_academic"
GROUP_TABLES = {"chat_group_attachments", "class_group_attachments"}
RECORD_INDEX = "ix_attendance_record_last_seen"
SUBJECT_CODE = "MIGRATION-QA"
SUBJECT_NAME = "Synthetic migration subject"


def run_command(url, module, *arguments):
    env = {**os.environ, "ENVIRONMENT": "testing", "DATABASE_URL": url, "DATABASE_FALLBACK_SQLITE": "false"}
    subprocess.run([sys.executable, "-m", module, *arguments], cwd=ROOT, env=env, check=True)


def alembic(url, *arguments):
    run_command(url, "alembic", "-c", "backend/alembic.ini", *arguments)


async def inspect_state(url, revision, *, group_schema, seed=False):
    from backend.app.models.entities import Subject

    engine = create_async_engine(url)
    try:
        async with engine.begin() as conn:
            actual_revision = await conn.scalar(text("SELECT version_num FROM alembic_version"))
            assert actual_revision == revision, actual_revision

            def inspect_schema(sync_connection):
                schema = inspect(sync_connection)
                tables = GROUP_TABLES.intersection(schema.get_table_names())
                assert tables == (GROUP_TABLES if group_schema else set()), tables
                for table in tables:
                    assert schema.get_pk_constraint(table)["constrained_columns"] == ["message_id"]
                    assert any(key["constrained_columns"] == ["message_id"] for key in schema.get_foreign_keys(table))
                indexes = {index["name"] for index in schema.get_indexes("attendance_records")}
                assert (RECORD_INDEX in indexes) == group_schema

            await conn.run_sync(inspect_schema)
            if seed:
                await conn.execute(insert(Subject).values(code=SUBJECT_CODE, name=SUBJECT_NAME, department="QA"))
            preserved = await conn.scalar(select(Subject.name).where(Subject.code == SUBJECT_CODE))
            assert preserved == SUBJECT_NAME, preserved
    finally:
        await engine.dispose()


def rehearse(url):
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    # This command checks for existing tables and refuses to modify a populated database.
    run_command(url, "scripts.bootstrap_database")
    head = ScriptDirectory.from_config(Config(str(ROOT / "backend/alembic.ini"))).get_current_head()
    alembic(url, "downgrade", PRE_GROUPS)
    asyncio.run(inspect_state(url, PRE_GROUPS, group_schema=False, seed=True))
    alembic(url, "upgrade", "head")
    asyncio.run(inspect_state(url, head, group_schema=True))
    alembic(url, "check")
    alembic(url, "downgrade", PRE_GROUPS)
    asyncio.run(inspect_state(url, PRE_GROUPS, group_schema=False))
    alembic(url, "upgrade", "head")
    asyncio.run(inspect_state(url, head, group_schema=True))
    alembic(url, "check")
    print(f"{make_url(url).get_backend_name()}: {PRE_GROUPS} ⇄ {head} verified with a preserved synthetic subject.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--postgres", action="store_true", help="Use the empty PostgreSQL database named in DATABASE_URL.")
    options = parser.parse_args()
    if options.postgres:
        url = os.environ.get("DATABASE_URL", "")
        if not url.startswith("postgresql+asyncpg://"):
            parser.error("--postgres requires an explicit postgresql+asyncpg DATABASE_URL")
        rehearse(url)
    else:
        with TemporaryDirectory(prefix="sams-migration-") as tmp:
            rehearse(f"sqlite+aiosqlite:///{Path(tmp) / 'scratch.db'}")


if __name__ == "__main__":
    main()
