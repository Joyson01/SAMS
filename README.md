<div align="center">

# SAMS: Smart Attendance Management System

**Face-recognition attendance, timetables and academic records for students, teachers and administrators.**

[![Live](https://img.shields.io/badge/live-sams.joyson01.me-ff7a1a)](https://sams.joyson01.me/)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.12x-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Database](https://img.shields.io/badge/DB-SQLite%20%7C%20PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)

[Live site](https://sams.joyson01.me/) · [Health](https://sams.joyson01.me/health) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Database](docs/database.md) · [Deployment](docs/deployment.md) · [Security](SECURITY.md) · [Test report](docs/testing-report.md)

</div>

---

## Contents

<details>
<summary>Show all sections</summary>

1. [Overview](#overview)
2. [Problem statement](#problem-statement)
3. [Proposed solution](#proposed-solution)
4. [Objectives](#objectives)
5. [Key features](#key-features)
6. [Technology stack](#technology-stack)
7. [System architecture](#system-architecture)
8. [Application workflow](#application-workflow)
9. [Modules by role](#modules-by-role)
10. [Face registration and recognition](#face-registration-and-recognition)
11. [Database](#database)
12. [Project structure](#project-structure)
13. [Getting started](#getting-started)
14. [Configuration](#configuration)
15. [Database setup and migrations](#database-setup-and-migrations)
16. [Production deployment](#production-deployment)
17. [API](#api)
18. [Authentication and authorization](#authentication-and-authorization)
19. [Security, privacy and biometric data](#security-privacy-and-biometric-data)
20. [Testing](#testing)
21. [Screenshots](#screenshots)
22. [Troubleshooting](#troubleshooting)
23. [Known limitations](#known-limitations)
24. [Future enhancements](#future-enhancements)
25. [Contributing](#contributing)
26. [License](#license)
27. [Developer](#developer)

</details>

## Overview

SAMS is a web application for running attendance in a college department. Teachers open an attendance session for a scheduled lecture and mark students manually, through a live camera, from a classroom photo or from a recorded lecture video. Students see their own attendance, timetable, marks and class announcements. Administrators manage the roster, timetable, accounts and reports. The project runs locally on a laptop with SQLite and in production on PostgreSQL at **https://sams.joyson01.me/**.

## Problem statement

Roll calls take lecture time, paper registers are copied into spreadsheets by hand, and proxy attendance is hard to detect. Students usually can't see their attendance percentage until it's too late to act. Face-recognition systems that exist for this are often closed, cloud-hosted, or quiet about how they store biometric data.

## Proposed solution

One self-hostable application that:

- keeps the **timetable, roster and attendance** in one database, so every lecture has a session and every student has one record per session;
- offers **several ways to mark attendance**, with face recognition as an aid and manual marking always available;
- has staff **review uncertain matches** instead of trusting a similarity score blindly;
- gives **students a portal** for their own records, corrections and face enrollment;
- **encrypts face templates**, records consent and lets students withdraw.

## Objectives

1. Cut the time spent taking attendance in a lecture.
2. Record one auditable attendance row per student per session.
3. Use face recognition only where its output can be checked by a person.
4. Give students timely visibility of their attendance.
5. Protect student data: role-based access, encrypted biometrics, audit logs.
6. Run on ordinary hardware (CPU inference), online or fully offline.

## Key features

| Area | What works |
| --- | --- |
| Attendance sessions | Create from the timetable or by hand, start, mark, correct, close. Closing marks unrecorded roster students absent. |
| Marking methods | Manual; live webcam with multi-frame verification; classroom photo with staff review; recorded video (background job). |
| Corrections | Audited staff overrides; student correction requests with administrator review. |
| Reports | Filters by class, subject and date; CSV, Excel and PDF export; dashboards per role. |
| Timetable | Weekly class timetable with lab batches, rooms, lecture owners, substitutes and cancellations. |
| Student portal | Overview, attendance history with a target calculator, timetable, marks and semester marksheets, profile, face setup, class space, events, notifications. |
| Teacher workspace | Daily dashboard, assigned classes, rosters, teaching logbook, marks entry. |
| Face enrollment | Guided multi-pose capture with quality and pose checks, consent gate, withdrawal, re-registration. |
| Communication | Class announcements, materials and assignments; classmate and group messaging (WhatsCat) with attachments. |
| Administration | Users and roles, student linking, roster import, classes, batches, subjects, rooms, teacher assignments, audit logs, health. |

## Technology stack

| Layer | Technology | Why |
| --- | --- | --- |
| Interface | React 18, TypeScript 5, Vite 6, Tailwind CSS, Lucide icons | Typed components, fast builds, route-level code splitting |
| API | Python 3.11, FastAPI, Pydantic 2, Uvicorn | Async I/O, request validation and generated OpenAPI |
| Data | SQLAlchemy 2 (async), Alembic, SQLite / PostgreSQL | One codebase for a laptop and a server; versioned migrations |
| Vision | InsightFace `buffalo_l` (SCRFD + ArcFace ResNet-50), ONNX Runtime CPU, OpenCV, NumPy, SciPy | Pretrained, widely used face models that run without a GPU |
| Security | bcrypt, PyJWT, `cryptography` (Fernet) | Password hashing, signed tokens, encrypted face templates |
| Reports | openpyxl, ReportLab | Excel and PDF exports |
| Tests | pytest, pytest-asyncio, httpx, Vitest, Testing Library, Playwright | Backend, frontend and browser checks |
| Deployment | Docker Compose, Nginx, systemd, Cloudflare | Containerised or bare-metal hosting behind HTTPS |

## System architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React SPA]
        Cam[Camera]
    end
    subgraph Backend["FastAPI backend (1 worker)"]
        API[API routers + role checks]
        SVC[Attendance · academics · portal · reports]
        REC[Recognition service<br/>in-memory gallery]
        AI[ai_engine: SCRFD → align → ArcFace → match → track]
    end
    DB[(SQLite / PostgreSQL)]
    Cam --> UI -- "REST + JWT, WebSocket" --> API
    API --> SVC --> DB
    API --> REC --> AI
    REC -- encrypted templates --> DB
```

Read [docs/architecture.md](docs/architecture.md) for the layers, runtime state and the four attendance paths.

## Application workflow

```mermaid
flowchart TD
    A[Admin: classes, subjects, timetable, roster] --> B[Admin: accounts, teacher assignments]
    B --> C[Student: consent + face enrollment]
    C --> D[Teacher: open session for a lecture]
    D --> E{Mark attendance}
    E -->|Manual| F[Attendance record]
    E -->|Live camera| G[Multi-frame verification] --> F
    E -->|Classroom photo| H[Staff review of matches] --> F
    E -->|Video| I[Background job, roster only] --> F
    F --> J[Teacher: corrections] --> K[Close session: rest marked absent]
    K --> L[Reports, exports, student portal]
```

## Modules by role

<details open>
<summary><strong>Administrator</strong></summary>

- Dashboard with institution totals and system health.
- **User accounts**: create staff and student accounts, reset passwords, link a student account to a roster record.
- **Students**: directory, search, roster import, profiles, face enrollment and removal.
- **Courses & rooms, Timetable, Lecture assignments**: subjects, classes, lab batches, weekly slots, lecture owners, substitutes, cancellations.
- **Teacher profiles**: assign classes to teachers.
- **Attendance**: every session, overrides, student correction review.
- **Marks and semester marksheets**: publish assessments and results.
- **Events, Classroom, WhatsCat**: announcements and messaging.
- **Recognition test, Anonymous detection, Audit logs, Settings**.

</details>

<details>
<summary><strong>Teacher (faculty)</strong></summary>

- Teaching dashboard: today's lectures, pending attendance, logbook and marks.
- My timetable, my classes and their rosters. Access is limited to assigned classes.
- Attendance sessions: manual, live camera, photo and video marking; corrections; close.
- Attendance reports for assigned classes.
- Teaching logbook (draft, submit, revise), marks entry, events, classroom posts.

</details>

<details>
<summary><strong>Student</strong></summary>

- Overview: today's timetable, attendance summary, face-registration status, announcements.
- Attendance: history by subject and date, percentage, target calculator, correction requests.
- Timetable (day and week), marks and marksheets, events, notifications.
- My profile: editable contact fields, face setup, data withdrawal, and a recognition check using the live camera, a photo, or a video (uploaded, or recorded in the browser).
- Class space and WhatsCat messaging with classmates.

</details>

<details>
<summary><strong>Department head and operator</strong></summary>

- **HOD**: department overview, classroom access and semester marksheets.
- **Operator**: dashboard, students, timetable, attendance sessions, live and photo attendance, enrollment and reports.

</details>

## Teacher IDs and capture-time checks

**Teacher IDs.** Each FACULTY and HOD account gets a Teacher ID (TCH0001, TCH0002, …) when it is created; existing accounts get one when the database is migrated. Teachers sign in with the Teacher ID (any letter case), their username or their email. Administrators set designation, mobile number and date of joining under **User accounts → Manage**, and see each teacher's last sign-in. Profile changes are audited.

**Capture-time checks for photos and videos.** Before a classroom photo or recorded video counts for a session, the server reads its original capture time (EXIF/XMP for photos, QuickTime/MP4 tags via `ffprobe` for videos) and compares it with the session's scheduled time in `INSTITUTION_TIMEZONE`, with `MEDIA_TIME_TOLERANCE_MINUTES` either side.

| Status | Meaning |
| --- | --- |
| Verified | Capture time inside the session window |
| Time mismatch / Date mismatch | Outside the window, or another day |
| Metadata unavailable | No original capture time (common for WhatsApp copies, screenshots, downloads). Upload time is never used instead |
| Timezone uncertain | A capture time without a timezone, read as institution time |
| Metadata inconsistent | Conflicting timestamps, or a time in the future |
| Live capture | Taken with the in-app webcam; checked against the server clock |

Anything other than Verified or Live capture, an edited file (editing-app signature), or a photo already used in **another** session opens an **Attendance verification warning**: *Cancel upload*, *Upload different file*, *Select different session* or *Request override*. An override needs a written reason; the reason, teacher, session, file metadata and server time go to the audit log. A flagged video is stored but not processed until someone decides. Duplicate and near-duplicate photos are detected with SHA-256 and a perceptual hash.

Metadata can be edited or removed, so a match is evidence, not proof. These checks reduce mistakes and make misuse visible; they do not make proxy attendance impossible. Browsers drop EXIF when they resize photos, so the app sends the first 256 KB of each original along with the resized copy. Install `ffmpeg` (for `ffprobe`) and optionally `exiftool` (HEIC photos) on the server; the Docker image includes both.

## Face registration and recognition

**Registration.** The student, or an administrator, gives consent and then captures the guided poses (`FRONT, LEFT_15, RIGHT_15, TILT_UP, TILT_DOWN, ROLL_RIGHT, BACKUP_FRONT` by default). The server checks face size, sharpness, brightness and head pose for each capture. It rejects a face that matches *another* student at cosine similarity ≥ 0.80. Each accepted pose becomes a 512-value ArcFace embedding, encrypted and stored in `face_profiles`. Photos are not kept.

**Recognition.**

1. **Detect**: SCRFD finds faces and five landmarks.
2. **Align**: a similarity transform produces a 112×112 crop.
3. **Embed**: ArcFace ResNet-50 produces a 512-value vector, L2-normalised.
4. **Match**: cosine similarity against the in-memory gallery of enrolled students, with an "unknown" outcome and a margin check between the top two candidates.
5. **Decide**, depending on the path:
   - *live*: a track must agree across frames (window 7, ≥ 4 frames, 75 % consistency) before the student is marked;
   - *photo*: faces are bucketed as **verified** (≥ 0.58 and clear margin), **needs review** (0.40–0.58 or close candidates) or **unknown**, and staff confirm before anything is saved;
   - *video*: a student must appear in ≥ 2 sampled frames (or score ≥ 0.65) and be on the session roster.

| Situation | Behaviour |
| --- | --- |
| No face | Empty result; nothing is marked |
| Several faces | Each is matched separately; one face can't mark two students, and one student can't be marked twice |
| Unknown face | Reported as unknown; nothing is marked |
| Already marked | The existing record is kept (absent can be recovered to present) |

Thresholds live in `.env` (`FACE_RECOGNITION_THRESHOLD`, `UNCERTAIN_LOWER_THRESHOLD`, `PHOTO_MARGIN`, …). A similarity score is **not** a probability. No classroom accuracy benchmark has been measured for this project, and still-photo matching has no reliable liveness check. See [docs/FACE_RECOGNITION.md](docs/FACE_RECOGNITION.md).

## Database

```mermaid
erDiagram
    USERS ||--o| USER_STUDENT_LINKS : "linked"
    STUDENTS ||--o| USER_STUDENT_LINKS : "linked"
    CLASSES ||--o{ BATCHES : has
    BATCHES ||--o{ STUDENTS : groups
    CLASSES ||--o{ TIMETABLE_ENTRIES : schedules
    SUBJECTS ||--o{ TIMETABLE_ENTRIES : "taught in"
    USERS ||--o{ TEACHER_CLASS_ASSIGNMENTS : teaches
    CLASSES ||--o{ TEACHER_CLASS_ASSIGNMENTS : "taught by"
    TIMETABLE_ENTRIES ||--o{ ATTENDANCE_SESSIONS : "held as"
    ATTENDANCE_SESSIONS ||--o{ ATTENDANCE_RECORDS : contains
    STUDENTS ||--o{ ATTENDANCE_RECORDS : receives
    STUDENTS ||--o{ FACE_PROFILES : "enrolled with"
    USERS ||--o{ AUDIT_LOGS : performs
```

There are 41 tables in eight groups: identity, directory, academics, attendance, biometrics, marks, communication and legacy devices. `attendance_records` has `UNIQUE (session_id, student_id)`. Read [docs/database.md](docs/database.md) for the table list, integrity rules, the location of each database, and how to switch databases safely.

## Project structure

```text
.
├── ai_engine/            detection, alignment, quality, recognition, tracking, verification, liveness
├── attendance_app/       legacy standalone app (kept for compatibility tests)
├── backend/
│   ├── alembic/          migrations (head: 20261210_teacher_ids_media)
│   └── app/
│       ├── api/v1/       29 routers: auth, students, attendance, recognition, media, portal, …
│       ├── core/         config, security, rate limits, biometrics, teacher access
│       ├── database/     async engine/session, SQLite helper
│       ├── models/       SQLAlchemy entities
│       ├── schemas/      Pydantic request/response models
│       └── services/     business logic
├── frontend/src/
│   ├── features/         pages grouped by domain (academics, attendance, users, …)
│   ├── components/       shared UI and camera/photo panels
│   ├── layouts/          shell and role navigation
│   └── services/         typed API clients
├── infra/                Dockerfiles, Nginx, systemd
├── scripts/              launcher, admin/bootstrap, imports, smoke and browser audits, demo
├── tests/                unit, integration, e2e, synthetic face fixtures
├── docs/                 architecture, API, database, deployment, testing, presentation
├── docker-compose.yml
├── start.sh / start.bat
└── requirements.txt / requirements.lock / pyproject.toml
```

## Getting started

### Prerequisites

- Python **3.11** (3.11–3.13 supported; 3.11 tested) or `uv`
- Node.js **20+** and npm
- About 2 GB of disk space for dependencies and the InsightFace model; a webcam for live attendance

### Install and run

```bash
git clone https://github.com/Joyson01/SAMS.git
cd SAMS
./start.sh          # Windows: start.bat
```

The launcher creates `.venv-attedel`, installs dependencies, creates `.env` and starts both services. Then open:

- App: **http://localhost:5173**
- API docs: **http://localhost:8000/api/v1/docs**
- Health: **http://localhost:8000/health**

An **empty** development database gets the account `admin` / `Admin@12345`; change its password under User accounts. You can also create the first admin at `/setup` or with `python -m scripts.create_admin`.

<details>
<summary>Manual setup (without the launcher)</summary>

```bash
python3.11 -m venv .venv-attedel && source .venv-attedel/bin/activate
pip install -r requirements.lock         # Linux/CPython 3.11; other platforms: requirements.txt
npm ci --prefix frontend
cp .env.example .env                     # then set SECRET_KEY
python -m scripts.check_models           # downloads/verifies InsightFace buffalo_l
uvicorn backend.app.main:app --env-file .env --port 8000 &
npm --prefix frontend run dev
```

</details>

## Configuration

All settings are environment variables; see [.env.example](.env.example). The main ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | `development` | `production` enables strict checks, rate limits and security headers |
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/sams_dev.db` | The one database the backend uses |
| `SECRET_KEY` | random (set by the launcher) | Signs tokens; must be unique in production |
| `BIOMETRIC_KEY` | empty (dev key file) | Fernet key for face templates; required in production |
| `BACKEND_CORS_ORIGINS` | localhost:5173 | Allowed browser origins |
| `ENABLE_API_DOCS` | unset | Unset: docs on in development, off in production |
| `FACE_RECOGNITION_THRESHOLD` / `UNCERTAIN_LOWER_THRESHOLD` / `PHOTO_MARGIN` | 0.58 / 0.40 / 0.05 | Photo-attendance decision rules |
| `ENROLLMENT_REQUIRED_POSES` | 7 poses | Guided enrollment poses |
| `INSTITUTION_TIMEZONE` | `Asia/Kolkata` | Dashboards and logbook dates |
| `MEDIA_TIME_TOLERANCE_MINUTES` | `5` | Minutes allowed before and after a session for a photo's or video's capture time |
| `MEDIA_OVERRIDE_ROLES` | `ADMIN,FACULTY,OPERATOR` | Roles that may use mismatched media with a written, audited reason |
| `CHAT_ATTACHMENT_MAX_MB` | `10` (max 24) | Largest chat/notes file. Set `VITE_CHAT_ATTACHMENT_MAX_MB` in `frontend/.env` to the same value before building |

### Upload limits and formats

| Upload | Formats | Limit | Notes |
| --- | --- | --- | --- |
| Chat and notes files | Any file type | 10 MB each (`CHAT_ATTACHMENT_MAX_MB`) | Photos (JPEG, PNG, WebP, HEIC/HEIF) are converted and resized in the browser first, so a 25–30 MB phone photo still fits |
| Profile, enrollment and face images | JPEG, PNG, WebP, HEIC/HEIF | 10 MB after in-browser resizing | Large phone photos are resized automatically |
| Staff photo attendance | JPEG, PNG, WebP | 20 MB | Faces are detected on the full photo plus 640 px tiles |
| Photo detection (anonymous) | JPEG, PNG, WebP | 15 MB, 24 megapixels | |
| Recorded lecture video | MP4, WebM, MOV, MKV, AVI | 500 MB | Streamed to disk in 1 MB chunks; nginx allows 510 MB on this route only |

Files are read the moment you pick or drop them. On a computer you can drag files onto an open chat.

## Database setup and migrations

```bash
python -m alembic -c backend/alembic.ini upgrade head     # new empty database
python -m scripts.bootstrap_database                      # or: create + stamp in one step
python -m scripts.check_migration_roundtrip               # rehearse up/down on a scratch DB
python -m scripts.import_teb_timetable                    # optional: sample TE-B timetable
```

Back up the database **and** the face key together before any migration. See [docs/database.md](docs/database.md#backup-and-restore).

### Local PostgreSQL 16 + pgvector & Production Sync

To run locally against an isolated PostgreSQL 16 + `pgvector` Docker container instead of SQLite:

```bash
# 1. Start local PostgreSQL 16 + pgvector (bound to 127.0.0.1:5432, uses LOCAL_PG_* from .env)
docker compose -f compose.local-db.yaml --env-file .env up -d --wait

# 2. Preview production -> local synchronization (read-only on production)
./scripts/sync_production_db.sh --dry-run

# 3. Synchronize a verified production snapshot into local PostgreSQL
./scripts/sync_production_db.sh
```

`scripts/sync_production_db.sh` backs up the existing local database first, validates the production dump (`pg_restore -l`) and SHA-256 checksum, requires explicit `RESTORE` confirmation before replacing the local database, runs `alembic -c backend/alembic.ini upgrade head`, and replaces restored `face_profiles` templates with synthetic local-key vectors by default so production biometric keys are never needed locally (use `--keep-biometrics` only when authorized). All backups and logs live in `backups/` (excluded from Git).

## Production deployment

Production runs on PostgreSQL behind HTTPS (Cloudflare → Nginx or a tunnel → one Uvicorn worker). Docker Compose (`docker compose up -d --build`) brings up PostgreSQL, the backend and Nginx. The step-by-step release, rollback and Cloudflare settings are in [docs/deployment.md](docs/deployment.md).

## API

REST under `/api/v1` (alias `/api`), with 176 operations in 25 groups. The main flow:

```text
POST /auth/login → POST /attendance/sessions → PUT /attendance/sessions/{id}/start
→ POST /attendance/manual | /recognition/process | /media-attendance/image/preview + /confirm | /media-attendance/video
→ PUT /attendance/records/{id}/override → PUT /attendance/sessions/{id}/close → GET /reports/export/{csv|xlsx|pdf}
```

Read [docs/api.md](docs/api.md) for conventions, the error format and the full endpoint inventory.

## Authentication and authorization

- Sign in with a username or email and a password. The server returns an access token (8 h) and a refresh token (7 days) tied to a revocable session.
- Passwords are bcrypt-hashed. New passwords need 8+ characters with a letter and a digit.
- Five roles: **ADMIN, HOD, FACULTY, OPERATOR, STUDENT**. The API enforces them on every route, not just in the UI.
- Teachers only reach students and sessions of classes assigned to them. Students only reach their own records.
- In production, sign-in and the expensive endpoints are rate-limited per IP.

## Security, privacy and biometric data

- Face embeddings are **encrypted at rest** (Fernet) and never returned by any API. Enrollment photos are not stored.
- **Consent** is recorded before enrollment. Students can **withdraw** (delete their templates) from My profile, and administrators can remove a student's face data.
- Every override, sign-in, failed sign-in and biometric action is written to the **audit log**.
- `.env`, databases, key files, uploads and model files are excluded from Git.
- Production rejects the development secret key and the default admin password, sends HSTS and CSP headers, and disables the API docs.

Read [SECURITY.md](SECURITY.md) for the full controls, the deployment checklist and the known gaps.

## Testing

```bash
source .venv-attedel/bin/activate
python -m pytest -q                         # backend unit + integration (in-memory DB)
npm --prefix frontend test                  # frontend unit tests
npm --prefix frontend run build             # TypeScript check + production build
python -m scripts.smoke_test                # HTTP + synthetic-face recognition on a disposable server
python -m scripts.check_migration_roundtrip # migrations on a scratch DB
CHROME_CHANNEL=chrome python -m scripts.browser_workspace_audit /tmp/sams-audit  # needs `pip install playwright`
```

The latest results (8 December 2026) are in [docs/testing-report.md](docs/testing-report.md). All test and audit scripts use disposable databases and fictional faces; none touch `data/sams_dev.db`.

## Screenshots

Captured from a disposable test server with fictional accounts.

| Teacher dashboard | Student overview (mobile) |
| --- | --- |
| ![Teacher dashboard](docs/screenshots/faculty-1440.png) | ![Student overview on a phone](docs/screenshots/student-375.png) |

| Operator workspace | Student workspace |
| --- | --- |
| ![Operator workspace](docs/screenshots/operator-1440.png) | ![Student workspace](docs/screenshots/student-1440.png) |

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "Invalid username, Teacher ID, email or password" | Check which database is running: `curl localhost:8000/health`, then look at `DATABASE_URL`. Student accounts exist only in the database where they were created. |
| `/health` shows `gallery_size: 0` although students are enrolled | The face key doesn't match the database. Restore the matching `data/.biometric.key` or `BIOMETRIC_KEY`. |
| "Port 8000/5173 is busy" | Another SAMS is running. Stop it, or set `BACKEND_PORT` / `FRONTEND_PORT`. |
| AI status not ready | Run `python -m scripts.check_models` to install or verify `buffalo_l`. |
| Camera won't start | Browsers allow cameras only on `localhost` or HTTPS. Check the site's camera permission. |
| Phone says "Can't access file" or the upload fails right after picking | The file is in Google Drive or another cloud app and is not on the phone. Download it to the phone first, then attach the downloaded copy. |
| "… must be 10 MB or less" | Only photos are shrunk automatically. Compress the PDF or export a smaller file, or raise `CHAT_ATTACHMENT_MAX_MB` (and `VITE_CHAT_ATTACHMENT_MAX_MB`). |
| Every uploaded photo says "Metadata unavailable" | The photo was shared through a messaging app or downloaded, which strips its capture time. Use the original from the phone's camera roll, or request an override with a reason. |
| Every video says "Metadata unavailable" on the server | `ffprobe` is not installed. Install `ffmpeg`, or use the Docker image. |
| `413 Request Entity Too Large` from nginx | The file is over the proxy limit for that route. Keep `CHAT_ATTACHMENT_MAX_MB` ≤ 24, or change `client_max_body_size` in `infra/nginx/nginx.conf` to match. |
| Production refuses to start | Set a unique `SECRET_KEY`, an explicit `DATABASE_URL`, and change the `admin` password. |

More in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Known limitations

- No measured recognition accuracy for this classroom: thresholds are configured, not calibrated on labelled local data.
- Still-photo matching has no reliable liveness or anti-spoofing check.
- Small, occluded, backlit or turned-away faces are often missed. Photo attendance relies on staff review for these.
- Gallery, trackers and rate limits live in memory: run **one** backend worker.
- SQLite is for single-machine use. Use PostgreSQL for multi-user deployments.
- Physical-webcam, phone-camera and GPU behaviour are checked manually, not by the automated suite.

## Future enhancements

- Calibrate thresholds on a consented, labelled local test set and publish the measured error rates.
- Add active liveness (blink or turn challenge) to student self-checks.
- Move the gallery and rate limits to a shared store so the backend can scale past one worker.
- Push notifications for low attendance; parent or guardian views.
- Offline-first mobile capture with later sync.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). In short:

1. Fork, then create a branch from `main`.
2. Keep changes focused; add or update tests next to the code you change.
3. Run `python -m pytest -q`, `npm --prefix frontend test` and `npm --prefix frontend run build` before opening a pull request.
4. Never commit `.env`, databases, key files, student data or face images.
5. Report security issues privately (see [SECURITY.md](SECURITY.md)).

## License

[MIT](LICENSE) © 2026 Smart Attendance Management System (SAMS) contributors.

The InsightFace `buffalo_l` models are downloaded separately and are subject to InsightFace's own license terms, which restrict commercial use. Check those terms before any commercial deployment.

## Developer

Developed and maintained by **[Joyson01](https://github.com/Joyson01)** as an academic project (Computer Engineering). Other contributors are listed in the repository's commit history.
