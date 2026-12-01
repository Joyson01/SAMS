# Atendel production readiness review, 1 December 2026

**Decision: ready for a supervised staging rehearsal. Routine campus deployment remains blocked.** A clean PostgreSQL installation, attendance capture, student recognition and report export worked together. A replay of the historical migrations failed. The clean bootstrap cannot upgrade an existing database.

## Scope and data

The audit started on a clean joyson checkout at 71a2f23. The React/TypeScript application uses Vite, a FastAPI service with SQLAlchemy, Alembic, SQLite or PostgreSQL, and an InsightFace/ONNX recognition pipeline. Administrator, department head, faculty, student and operator workspaces use the same API. Student records link to login accounts. Classes, subjects, timetables and staff assignments define the scope of attendance sessions. Attendance records are unique per student and session.

Tests that write records used generated accounts and disposable databases. A read-only copy of the local roster preview passed SQLite integrity and foreign-key checks and contained zero duplicate student/session pairs across 28 tables. All screenshots of role workspaces use QA identities. The existing preview database and its login configuration were retained when restarting the local app.

## Findings and fixes

| Severity | Finding | Resolution and evidence |
|---|---|---|
| High | Bulk attendance could commit earlier students before encountering an invalid student. In-memory presence could disagree with persisted records. | Validated the full batch, serialized marking with session closure, and published presence after commit. Failure/retry, automatic recovery, repeat-frame and deduplication tests cover these paths. |
| High | Staff reports counted excused absences as absences and unheld sessions as held. | Corrected status aggregation, preserved the established attendance-rate denominator, and added mixed-status regression coverage. Fixed zero-minute grace and recovery audit remarks. |
| High | The administrative reset helper could select an account using only one of its two identifiers. A reset left active sessions in place. | Both identifiers must match. Existing sessions are revoked in the same transaction as the reset. The test exercises both rejection of a conflicting identifier and revocation after a legitimate reset. |
| High | Startup ran development schema synchronization against production databases. A connection failure could switch databases outside Compose. | Production skips implicit schema edits and automatic SQLite fallback. Explicit empty-database provisioning remains available. Runtime SQLite connections enforce declared foreign keys. |
| High, open | The historical migration chain references a missing timetable_entries table. | Reproduced on disposable PostgreSQL 16.2. Rehearse an upgrade on a restored copy of the actual target revision before authorizing changes to existing records. |
| Medium | Temporary session verification or refresh outages signed users out. | Recoverable errors now retain the session and offer a retry. An actually revoked session still returns the user to sign-in. Browser probes covered both outcomes. |
| Medium | Authentication challenges lost response headers, anonymous registration had no independent throttle, and database failures could expose driver detail. | Preserved challenge headers, bounded registration separately, offloaded credential hashing, removed raw errors from public health responses and hid bound SQL parameters in engine errors. Reviewed server authorization and exercised role-scoped service tests. |
| Medium | Production settings differed between entry points. The systemd service used two workers despite process-local recognition and rate-limit state. | Normalized production mode, defaulted debug off, forwarded the optional first-admin token in Compose, and set the service unit to one worker. |
| Medium | Dark selected tabs had 1.50:1 text contrast. Screen-reader names differed from visible controls. Unlinked students got unclear notification feedback. | Shared theme foreground raised measured contrast to 8.80:1. Fixed profile and weekday accessible names, and added specific unlinked-account feedback. Kept existing reduced-motion interactions. |
| Medium | The report loaded full ORM objects and the dashboard repeated the fallback report query. | Moved grouping to SQL, selected the fields needed, and reused the dashboard result. See measurements below. |
| Low | Missing hash-named assets could return the SPA HTML shell. Production static responses lacked basic framing and content-type restrictions. | Nginx now returns 404 for missing assets, caches hashed assets, negotiates gzip, and sends restrictive framing, base and object directives. The standalone FastAPI production HTML response also sends the headers. |
| Low | Alembic sent connection URLs through INI interpolation, which could reject URL-encoded credentials. The browser smoke script targeted retired sign-in text and controls. | Passed URLs directly to SQLAlchemy/Alembic, exercised an encoded URL, refreshed selectors and made installed Chrome selectable. Added a PostgreSQL bootstrap/drift job to the CI configuration. |

## Verification by feature

PASS means the named scenario passed. It does not imply exhaustive coverage of every control or platform.

| Status | Feature | Scope verified |
|---|---|---|
| PASS | Account lifecycle | Browser registration, sign-in, admin bootstrap, sign-out, reload, temporary service errors and real session revocation. API tests cover refresh, expiry handling, duplicate registration, staff account updates and linking. |
| PASS | Dashboard access and navigation | 42 role/page combinations at 320, 375, 430, 768, 1024, 1440 and 1920 pixels. All 294 combinations fit the viewport. No unexpected HTTP, JavaScript or console errors in the final matrix. Server tests cover student privacy, department boundaries and faculty class assignments. |
| PASS | Attendance and correction | Session creation/start/close, recognition verification, idempotent photo confirmation, attendance records, bulk failure/retry, and export. PostgreSQL HTTP scenario produced one present and one absent record and a matching CSV. |
| PASS | Classes, subjects, timetable, batch and staff assignments | API tests cover CRUD, idempotent mapping, roster filtering, slot validation, assignment and role scoping. Browser checks cover the associated pages. |
| PASS | Student records, import and classroom | Tests cover import preview, invalid rows, safe retries, academic records, messages, classroom scoping and semester results. |
| PASS | Reports and downloads | Tests cover filters, date validation, scoped exports and spreadsheet text handling. Verified CSV against the two final PostgreSQL attendance records. |
| PASS | Clean database and recovery | Fresh PostgreSQL 16.2 bootstrap, revision at head and zero Alembic drift. Restored the disposable database from a custom-format dump to a second database and compared attendance counts. SQLite tests cover refusal to bootstrap nonempty databases. |
| PASS | Local proxy and production frontend | A clean npm install, TypeScript compilation and Vite build succeeded. Compose configuration validated. An isolated Nginx TLS listener served the SPA and a real bundle, proxied health, returned 404 for a missing asset and emitted the expected headers. |
| PARTIAL | Accessibility and interaction | 84 automated WCAG scans across desktop light and mobile dark modes found zero violations. Browser coverage includes session recovery and navigation. Manual assistive-technology testing and every nested form/dialog permutation remain outstanding. |
| PARTIAL | Uploads, live devices and biometric accuracy | File-backed Chromium camera exercised enrollment, switching students, recognition and camera stop. Real-image local HTTP tests exercised the front pose. Physical devices, seven-pose enrollment, field precision and peak-load latency need campus testing. |
| PARTIAL | Search, pagination, settings and notifications | Page rendering and representative filters, account linking, unlinked state and report data were tested. Exhaustive interaction with each filter, page size and preference combination was outside the measured matrix. |
| PARTIAL | Dependency and application security | npm audit reported zero findings for the frontend lockfile. pip-audit reported zero known advisories for the 73 distributions in the tested backend environment. Static review and defensive regression tests covered configuration, session handling, scope, input validation and upload limits. Container OS packages, legacy optional environments and independent penetration testing remain unassessed. |
| FAIL | Historical Alembic replay | A disposable replay failed on a missing relation. This blocks an unqualified release over existing installations. |
| NOT TESTED | Campus deployment and operations | Actual Docker images/daemon, campus certificates and device trust, physical cameras, peak concurrent users, institutional restore and failover, field Web Vitals and screen-reader usability. |

## Regression evidence

Baseline pytest completed with 224 passing tests and six warnings. Final pytest completed with **234 passing tests and six warnings** in 95.09 seconds. The warnings came from dependencies and Alembic configuration. An intermediate regression run caught two SQLite timestamp mismatches during repeated attendance marking. Refreshing persisted records before building responses restored the existing timestamp contract, and both original tests passed without changing their expectations.

The final Chromium camera smoke and immutable-bundle workspace audit passed. Changed Python files passed Ruff fatal-error checks. Changed frontend TypeScript files passed focused ESLint correctness rules, and the production build passed TypeScript compilation. The PostgreSQL CI job was exercised locally with its minimal dependency set; the remote workflow has not run for these local changes.

## Measurements

The analytics benchmark used 200 synthetic students, 50 completed sessions, 10,000 marks, five fresh SQLite sessions per revision. Median time fell from **1,014.1 ms to 15.5 ms** and SQL statements from **5 to 3**. The fixture returned **80%** attendance before and after. This measures one workload; PostgreSQL reporting at campus scale requires a separate load test.

Across five local role runs, LCP ranged from **88–272 ms**, CLS from **0–0.0514**, and the longest observed interaction per role from **48–112 ms**. These are local browser samples. Field INP and low-end phone performance have not been established.

## Release gates

1. Inventory the target database revision and schema on a restored copy. Reconcile the migration gap, student counts, marks, constraints and linked media there before approving an upgrade.
2. Run the actual backend, frontend and PostgreSQL images in staging with the campus certificate and a nondefault administrator. Exercise login, phone capture, upload, network interruption and restore there.
3. Confirm campus timezone and timetable behavior around midnight and term boundaries. Validate physical-camera recognition, opt-out/manual attendance, privacy and retention practices with the institution.
4. Exercise simultaneous teaching sessions at expected load. Keep a single recognition worker until gallery, stream, session coordination and rate-limit state have a supported multi-worker design.

## Changed files

- `.github/workflows/checks.yml`
- `README.md`
- `backend/alembic/env.py`
- `backend/app/api/v1/attendance.py`
- `backend/app/api/v1/auth.py`
- `backend/app/api/v1/health.py`
- `backend/app/core/config.py`
- `backend/app/core/rate_limit.py`
- `backend/app/database/session.py`
- `backend/app/main.py`
- `backend/app/services/attendance_service.py`
- `backend/app/services/auth_service.py`
- `backend/app/services/dashboard_service.py`
- `backend/app/services/report_service.py`
- `docker-compose.yml`
- `docs/BROWSER_RESULT.json`
- `docs/GO_LIVE.md`
- `docs/PRODUCTION_AUDIT_2026-12-01.md`
- `docs/SMOKE_RESULT.json`
- `docs/screenshots/enrollment.png`
- `docs/screenshots/recognition-mobile.png`
- `docs/screenshots/recognition.png`
- `frontend/src/App.tsx`
- `frontend/src/components/Header.tsx`
- `frontend/src/components/PhotoAttendancePanel.tsx`
- `frontend/src/components/StudentNotifications.tsx`
- `frontend/src/components/auth/AuthPage.tsx`
- `frontend/src/features/academics/TimetableEditor.tsx`
- `frontend/src/features/live/LaptopAttendancePage.tsx`
- `frontend/src/features/media/MediaAttendancePage.tsx`
- `frontend/src/features/timetable/StudentTimetable.tsx`
- `frontend/src/services/api.ts`
- `infra/nginx/nginx.conf`
- `infra/systemd/atteddel.service`
- `scripts/bootstrap_admin.py`
- `scripts/browser_smoke.py`
- `scripts/browser_workspace_audit.py`
- `tests/integration/test_account_setup.py`
- `tests/integration/test_attendance_api.py`
- `tests/integration/test_database_bootstrap.py`
- `tests/integration/test_health_api.py`
- `tests/integration/test_startup_behavior.py`
- `tests/unit/test_config.py`
- `tests/unit/test_reports_service.py`
