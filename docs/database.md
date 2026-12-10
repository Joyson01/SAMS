# Database

SAMS uses SQLAlchemy 2 (async) with **SQLite** for local development and **PostgreSQL** in production. One `DATABASE_URL` selects the database for the whole backend.

## Which database is in use

| Environment | `DATABASE_URL` | How to confirm |
| --- | --- | --- |
| Local (`./start.sh`) | `sqlite+aiosqlite:///./data/sams_dev.db` from `.env` | `curl localhost:8000/health` → `database.db_type: sqlite` |
| Production (sams.joyson01.me) | PostgreSQL (asyncpg) | `curl https://sams.joyson01.me/health` → `database.db_type: postgresql` |
| Tests | `sqlite+aiosqlite:///:memory:` | set in `tests/conftest.py` |
| Smoke, browser and demo scripts | a temporary SQLite file deleted on exit | `scripts/smoke_test.py`, `scripts/submission_demo.py` |

Every module reads the same setting:

- `backend/app/database/session.py`: the async engine and sessions used by all API routes.
- `backend/alembic/env.py`: migrations.
- `backend/app/database/sqlite_adapter.py`: a small direct-SQLite helper used by the media diagnostic. It now derives its file from `DATABASE_URL` and disables itself for PostgreSQL. It used to be hard-wired to `data/sams_dev.db`.
- `backend/app/services/face_recognition_service.py`: reads `DATABASE_URL` to load the face gallery.

`DATABASE_FALLBACK_SQLITE` lets a development server fall back to `SQLITE_FALLBACK_URL` when PostgreSQL is unreachable. It never applies in production, and the local `.env` sets it to `false`.

`attendance_app/` is the legacy app with its own `attendance.db` under `APP_DATA_DIR`. The main application does not use it.

## Entity relationships

```mermaid
erDiagram
    USERS ||--o{ AUTH_SESSIONS : "signs in with"
    USERS ||--o| USER_STUDENT_LINKS : "linked to"
    STUDENTS ||--o| USER_STUDENT_LINKS : "linked to"
    USERS ||--o{ TEACHER_CLASS_ASSIGNMENTS : teaches
    CLASSES ||--o{ TEACHER_CLASS_ASSIGNMENTS : "taught by"
    CLASSES ||--o{ BATCHES : "split into"
    BATCHES ||--o{ STUDENTS : groups
    CLASSES ||--o{ CLASS_SUBJECTS : offers
    SUBJECTS ||--o{ CLASS_SUBJECTS : "offered in"
    CLASSES ||--o{ TIMETABLE_ENTRIES : schedules
    SUBJECTS ||--o{ TIMETABLE_ENTRIES : "scheduled as"
    TIMETABLE_ENTRIES ||--o{ ATTENDANCE_SESSIONS : "held as"
    CLASSES ||--o{ ATTENDANCE_SESSIONS : "attended by"
    ATTENDANCE_SESSIONS ||--o{ ATTENDANCE_RECORDS : contains
    STUDENTS ||--o{ ATTENDANCE_RECORDS : receives
    STUDENTS ||--o{ FACE_PROFILES : "enrolled with"
    STUDENTS ||--o{ STUDENT_PORTAL_REQUESTS : raises
    ATTENDANCE_RECORDS ||--o{ STUDENT_PORTAL_REQUESTS : "corrected by"
    ATTENDANCE_SESSIONS ||--o{ MEDIA_PROCESSING_JOBS : "video jobs"
    USERS ||--o{ AUDIT_LOGS : performs
```

Students and login accounts are separate. `students.class_name` stores the class name (for example `TE-B`), and session rosters match on it. Each student belongs to at most one lab batch.

## Tables

There are 41 tables, defined in `backend/app/models/entities.py`, `classroom.py`, `academic_records.py`, `semester_result.py`, `student_profile.py`, `teaching.py` and `chat_group.py`.

| Group | Tables |
| --- | --- |
| Identity | `users`, `auth_sessions`, `user_student_links`, `audit_logs` |
| Directory | `students`, `student_portal_details`, `student_profile_extensions` |
| Academics | `classes`, `batches`, `subjects`, `class_subjects`, `timetable_entries`, `teacher_class_assignments`, `teaching_slot_owners`, `teaching_exceptions`, `teaching_logbook`, `academic_events` |
| Attendance | `attendance_sessions`, `attendance_records`, `presence_events`, `attendance_anomalies`, `student_portal_requests`, `media_processing_jobs`, `attendance_media` |
| Biometrics | `face_profiles`, `recognition_events` |
| Marks | `academic_assessments`, `academic_marks`, `academic_mark_history`, `semester_results` |
| Communication | `classroom_posts`, `assignment_submissions`, `class_group_attachments`, `classmate_messages`, `classmate_attachments`, `chat_groups`, `chat_participants`, `chat_group_messages`, `chat_group_attachments` |
| Devices (legacy) | `cameras`, `mobile_pairing_sessions`, `sync_queue` |

### Integrity rules

- `attendance_records` has `UNIQUE (session_id, student_id)`, so there is one record per student per session. Repeat marks update that row instead of adding another.
- `attendance_media` stores each photo or video used as attendance evidence: SHA-256, original-header SHA-256, a 64-bit perceptual hash, capture metadata without GPS coordinates, the capture-time `verification_status`, earlier reuse, and any override (reason, user, time). `UNIQUE (session_id, sha256)`. FKs: `session_id` → `attendance_sessions` (cascade), `job_id` → `media_processing_jobs` (set null), `uploaded_by` / `override_by` → `users` (set null).
- `users.staff_code` (unique, nullable) holds Teacher IDs such as TCH0001. `users` also has `phone`, `designation`, `joined_on` and `last_login_at`.
- Lecture dates and times are institution-local wall-clock times (`INSTITUTION_TIMEZONE`), not UTC. Use `backend/app/core/clock.py` to compare them with server timestamps.
- `students.student_code`, `students.roll_number` and `students.email` are unique. So are `users.username` and `users.email`.
- Foreign keys use `ondelete` rules: deleting a session cascades to its records, and deleting a batch that still has students is blocked.
- 127 indexes cover the common filters (class, status, session, date).

## Migrations

Alembic lives in `backend/alembic/`, and the current head is **`20261210_teacher_ids_media`** (adds Teacher IDs and staff profile fields to `users`, backfills Teacher IDs for existing FACULTY/HOD accounts in creation order, and creates `attendance_media`; additive only).

```bash
# New empty database
python -m alembic -c backend/alembic.ini upgrade head
python -m alembic -c backend/alembic.ini current

# Or create the full schema and stamp it in one step (empty databases only)
python -m scripts.bootstrap_database

# Rehearse every migration up and down on a scratch database
python -m scripts.check_migration_roundtrip
```

In development, `init_db_schema()` also runs `create_all` plus a few column patches at startup, so older local SQLite files keep working. In production, startup never changes the schema.

**Local databases created by the development startup have no `alembic_version` row.** Before you run Alembic against one, back it up, confirm its schema matches the head (`python -m alembic -c backend/alembic.ini check`), then `stamp head`.

## Local database files

| Path | What it is |
| --- | --- |
| `data/sams_dev.db` | The file the local app opens. |
| `~/.local/state/sams/local-run/preview.sqlite3` | The real TE-B roster copy: 66 students, 68 student accounts, 62 face templates, 17 sessions. Its face templates need the `biometric.key` stored next to it. |
| `data/backups/` | Backups taken before database changes. |

### Switching the local app to another database file

1. Stop the app (Ctrl+C in the launcher terminal).
2. Back up `data/sams_dev.db` and `data/.biometric.key`.
3. Copy the new file in with `sqlite3 SOURCE ".backup data/sams_dev.db"`. This includes any pending WAL pages, which a plain `cp` would miss.
4. Copy the matching face key to `data/.biometric.key` (mode 600), or set `BIOMETRIC_KEY`.
5. Start the app and confirm `/health` shows the expected `gallery_size`.

## Backup and restore

```bash
# SQLite: a consistent online backup
sqlite3 data/sams_dev.db ".backup data/backups/sams-$(date +%F).db"

# PostgreSQL
pg_dump --format=custom "$DATABASE_SYNC_URL" > sams-$(date +%F).dump
pg_restore --clean --if-exists -d "$DATABASE_SYNC_URL" sams-YYYY-MM-DD.dump
```

Always back up the face key (`BIOMETRIC_KEY` or `data/.biometric.key`) with the database. A restored database cannot decrypt its templates without the key that encrypted them.
