# Final audit report: 8 December 2026

Scope: the local checkout `SAMS-release-20261206` and read-only checks of https://sams.joyson01.me/. The evidence behind every result is in [testing-report.md](testing-report.md).

## Overall health

**Code: good. Local data setup: not yet presentation-ready. It needs one approved step.**

- The application is stable: 270 backend tests, the frontend tests, TypeScript, the production build, migrations, the HTTP smoke test and a 62-page browser audit all pass. Dependency audits are clean.
- Role and class-scope access control held in every probe, including against the real roster data.
- Two real defects affected production behaviour and are fixed in code: video attendance bypassed the configured database, and diagnostic uploads were retained on disk. They take effect when production is redeployed.
- **The local app at http://localhost:5173 is still serving a database with 66 placeholder students**, not the real TE-B roster. The switch is prepared but needs your approval (see below).

## Database verification

| Database | Location | Contents | Used by |
| --- | --- | --- | --- |
| Live local DB | `data/sams_dev.db` | TE-B timetable + **66 placeholder students** (added on 8 Dec at your earlier request), 1 admin | The app running on :8000 / :5173 |
| **Real roster** | `~/.local/state/sams/local-run/preview.sqlite3` | 66 TE-B students, 68 student accounts, 1 admin, 62 face templates (10 students), 17 sessions, 1,056 records | Nothing yet |
| Production | PostgreSQL behind sams.joyson01.me | Not inspected (read-only health only): connected, gallery 10 | Production backend |
| Older copies | `~/.local/state/sams/te-b-preview/academic-preview.sqlite3`, `local-run/before-profile-fix-*.sqlite3`, `sams-backups/handoff-preview-*.sqlite3`, `~/.codex/worktrees/atend-latest/data/sams_dev.db` | Earlier snapshots | Nothing |
| Backup | `data/backups/sams_dev-before-66-students.db` | The local DB before the placeholders | — |

Evidence:

- The running backend's `/health` reports `sqlite`, connected, with gallery 0. `.env` sets `DATABASE_URL=sqlite+aiosqlite:///./data/sams_dev.db` and `DATABASE_FALLBACK_SQLITE=false`.
- Every backend module now resolves its database from `DATABASE_URL`. One module (`sqlite_adapter.py`) was hard-wired to `data/sams_dev.db` and is fixed.
- The real roster's face templates decrypt with `local-run/biometric.key` (62/62) and not with the current `data/.biometric.key` (0/62). Both must be switched together.
- On a scratch copy of the real roster: the roster had 66 students, a new session persisted across a backend restart, and a student's portal showed only their own data.
- The real roster's 66 student logins (for example `224joyson2002`) all verify against the passwords in `~/.codex/worktrees/9d40/Atend/data/local-student-accounts.csv`. The three `~/.local/state/sams/te-b-*-logins.csv` files are outdated.

## Findings

### Critical

| ID | Finding | Status |
| --- | --- | --- |
| C1 | The local demo app uses the wrong database: `data/sams_dev.db` holds 66 **placeholder** students instead of the real roster. These placeholders were inserted at your earlier request, before the rule against fabricated records. Demonstrating on them would misrepresent the data. | **Prepared, needs approval.** A swap script backs up the current DB and key, then installs the real roster and its key. |

### High

| ID | Finding | Status |
| --- | --- | --- |
| H1 | **Video attendance ignored `DATABASE_URL`.** It read and wrote a hard-coded `data/sams_dev.db`, so on production (PostgreSQL) video marks never reached the real database. It also marked any recognised student, even one not on the session roster. | **Fixed.** Recognition runs in the worker thread; marking goes through `AttendanceService.mark_attendance_batch` (session lock, late and absent rules, live presence) and only for the session roster. The direct SQLite helper follows `DATABASE_URL` and disables itself for PostgreSQL. New test `tests/integration/test_video_attendance_marking.py`. |
| H2 | **All 66 real student accounts use 4-digit numeric PINs** (about 10,000 combinations; 2 contain the roll number), below the app's own 8-character policy. A plaintext list of all passwords sits in 5 copies under `~/.codex/worktrees/*/Atend/data/`. Production shows the same gallery size, so it likely uses the same accounts. | **Open, needs approval:** reset to policy-compliant passwords, share them privately, delete the plaintext lists. |
| H3 | **The Git checkout is broken.** `.git` points to `/home/joyson/Documents/Atend/.git/ui-redesign/.git/worktrees/…`, which no longer exists, so there is no status, history or commit here. | **Open, needs a decision:** clone the repository fresh and copy these changes in, or re-attach the worktree. Nothing was committed. |

### Medium

| ID | Finding | Status |
| --- | --- | --- |
| M1 | The admin "analyze image" diagnostic kept a copy of every uploaded photo in `data/uploads/media/` (never read again), although it is described as making no changes. | **Fixed:** removed the write. |
| M2 | Production serves `/api/v1/docs` and `/openapi.json` publicly. | **Fixed in code:** `ENABLE_API_DOCS` (off by default in production). Live after redeploy. |
| M3 | `http://sams.joyson01.me/` returns 200 instead of redirecting to HTTPS. | **Open:** turn on Cloudflare "Always Use HTTPS". |
| M4 | 10 students have face templates but no consent timestamp (`student_profile_extensions` is empty in the real roster). Those enrollments came before the consent gate. | **Open:** record consent or re-enroll. |
| M5 | The real local DB has the default admin password `Admin@12345`. Production refuses to start with it, but the local demo accepts it. | **Open, needs approval** (it changes the real DB). |
| M6 | `infra/systemd/atteddel.service` runs as `root` on `0.0.0.0`. | Documented a hardened setup in [deployment.md](deployment.md); file unchanged. |
| M7 | Local SQLite databases created at dev startup have no `alembic_version`, so Alembic can't upgrade them as-is. | Documented the stamp procedure in [database.md](database.md). |
| M8 | **Non-image files picked on a phone could fail after selection** ("Can't access file", or a failed upload). Android document providers (Google Drive, Downloads) hand the browser a file that can become unreadable a moment later, and chat read it only at upload time. *(Added 10 December.)* | **Fixed:** chat reads each file the moment it is picked or dropped (`frontend/src/utils/selectedFiles.ts`). If the phone refuses, the message says to download the file to the phone first. Browser-tested in emulation; not tested on a physical phone. |
| M9 | **Recorded lecture videos were read whole into memory** (up to 500 MB per request) before being written to disk. *(Added 10 December.)* | **Fixed:** streamed to disk in 1 MiB chunks; partial files removed on error. New test `tests/unit/test_video_upload_streaming.py`. |
| M10 | **nginx allowed 46 MB on video uploads although the backend accepts 500 MB**, so production video uploads over 46 MB got a 413 from the proxy. *(Added 10 December.)* | **Fixed in config:** the two video routes allow 510 MB, request buffering off, 10-minute timeouts. Live after redeploy. |

### Low

| ID | Finding | Status |
| --- | --- | --- |
| L1 | Diagnostic upload of a non-image returned HTTP 500. | Fixed → 422 |
| L2 | An empty face image returned 413 (too large). | Fixed → 400 (enrollment + recognition) |
| L3 | `ai_engine/pipeline/video_pipeline.py` used `Any` without importing it. | Fixed |
| L4 | The student profile showed "Couldn't fetch" for fields that are just empty, which looked like an error. | Fixed → "Not provided" |
| L5 | The browser audit script broke on the optional student face-setup reminder dialog. | Fixed (closes the dialog like a user would) |
| L6 | 76 unused imports or variables (pyflakes). | Fixed: 71 removed; 2 unused locals and `__init__` re-exports left as they are |
| L7 | The test suite writes fixture images and videos into the project's `data/uploads/` and `outputs/`. | Open |
| L8 | README facts were stale (migration head, viewport count). | Fixed (README rewritten) |
| L9 | Build warning for chunks over 800 kB (`heic-to`, PDF worker). | Accepted: both load lazily |
| L10 | `docs/` has overlapping older files (`ARCHITECTURE.md`, `API.md`, `API_ROUTES.md`, dated reports) beside the new lowercase docs. | Open, needs approval to remove |
| L11 | Tokens are kept in `sessionStorage`. | Documented in SECURITY.md |
| L12 | In the admin sidebar, "Teaching" appears above "Workspace / Dashboard". | Fixed: role-specific section order |
| L13 | The 10 MB chat limit was hard-coded in four places (frontend, service, middleware, Office edit). | Fixed: `CHAT_ATTACHMENT_MAX_MB` / `VITE_CHAT_ATTACHMENT_MAX_MB`; messages show the configured value |
| L14 | `.gitignore` did not cover `logs/`, most of `outputs/` (757 MB, including detected classroom photos and a demo-video build), or key and certificate files. | Fixed |
| L16 | **Lecture times compared as UTC** in photo confirmation, live marking and the dashboard, although they are IST wall-clock times: "late" was 5½ hours off. *(Added 10 December.)* | Fixed (`core/clock.py`) |
| L17 | Video uploads used the client's 30-second request timeout. *(Added 10 December.)* | Fixed |
| L15 | `todo.md` in the repository root is a pasted AI prompt, not a task list. | Open: move or remove before publishing (not changed: needs your decision) |

## Security review summary

No exploitable injection, IDOR, privilege escalation or authentication bypass was found in the probes ([testing-report.md](testing-report.md)). The open security items are H2, M2 (until redeploy), M3, M4, M5 and M6. Controls and gaps are documented in [SECURITY.md](../SECURITY.md).

## Performance

No optimisation work was needed for a classroom-sized workload, and none was done for its own sake. Measured: lab LCP is about 100 ms per role, CLS 0.0002, and the longest interaction 24–40 ms (localhost). The initial JS entry is 94 kB, with heavy viewers lazy-loaded. Production DB latency is 1.4 ms. Removing the per-upload disk write (M1) also saves I/O on diagnostics.

## Files changed

| File | Change |
| --- | --- |
| `backend/app/database/sqlite_adapter.py` | Follows `DATABASE_URL`; disabled for non-SQLite |
| `backend/app/services/media_attendance_service.py` | Video marking through the ORM, roster-scoped |
| `backend/app/services/media_processing_service.py` | No longer stores raw uploads |
| `backend/app/api/v1/media_attendance.py` | Decode error → 422 |
| `backend/app/services/enrollment_service.py`, `backend/app/api/v1/recognition.py` | Empty upload → 400 |
| `backend/app/core/config.py`, `backend/app/main.py` | `ENABLE_API_DOCS` / `api_docs_enabled` |
| `ai_engine/pipeline/video_pipeline.py` | Missing `Any` import |
| `frontend/src/features/users/StudentProfileCard.tsx` | "Not provided" for empty fields |
| `scripts/browser_workspace_audit.py` | Handles optional dialogs; 9 widths (10 Dec) |
| `frontend/src/utils/selectedFiles.ts`, `uploadLimits.ts`, `components/Classmates.tsx` | Read files at selection, configurable limit, drag-and-drop, clearer errors (10 Dec) |
| `backend/app/services/media_attendance_service.py`, `api/v1/media_attendance.py` | Streamed video uploads (10 Dec) |
| `backend/app/core/config.py`, `services/chat_attachments.py`, `core/rate_limit.py`, `api/v1/classmates.py` | `CHAT_ATTACHMENT_MAX_MB` (10 Dec) |
| `infra/nginx/nginx.conf` | Video upload location (10 Dec) |
| `scripts/browser_upload_e2e.py`, `tests/unit/test_video_upload_streaming.py`, `frontend/src/utils/selectedFiles.test.ts` | New tests (10 Dec) |
| `CONTRIBUTING.md`, `.gitignore`, `.env.example` | New / extended (10 Dec) |
| `tests/integration/test_video_attendance_marking.py` | New regression test |
| `.env.example` | Documents `ENABLE_API_DOCS` |
| `README.md`, `CHANGELOG.md`, `SECURITY.md` | Rewritten, updated, new |
| `docs/architecture.md`, `database.md`, `api.md`, `deployment.md`, `testing-report.md`, `presentation-guide.md`, `final-audit-report.md` | New |
| `docs/screenshots/*.png`, `docs/browser-audit-2026-12-08.json` | Synthetic-data screenshots and audit output |
| Removed | Two probe artefacts this audit created (`data/uploads/media/0baeffa7_blank.jpg`, `outputs/blank_detected.jpg`) |

## Actions requiring your approval

1. **Switch the local app to the real roster** (C1): stop SAMS, run the prepared script, restart. This also removes the placeholder students.
2. **Change the local `admin` password** (M5) after the switch.
3. **Reset student passwords** to meet the policy and delete the plaintext lists (H2), locally and in production.
4. **Redeploy production** with these fixes (H1, M1, M2), and turn on **Always Use HTTPS** in Cloudflare (M3).
5. **Fix Git** (H3) and commit. No commit, push or history change has been made.
6. **Record consent** for the 10 legacy enrollments or re-enroll them (M4).
7. **Remove superseded docs** in `docs/` (L10), and decide on `todo.md` (L15).

## Presentation readiness

| Area | Ready? |
| --- | --- |
| Code, build, tests | Yes |
| All roles working (API + browser) | Yes |
| Attendance rules (duplicates, close, corrections, reports) | Yes, verified on a copy of the real roster |
| Face recognition | Yes on synthetic faces and real templates; live-camera accuracy is unmeasured, so show it with manual fallback |
| Documentation and presentation guide | Yes |
| **Local demo data** | **No, until action 1 is done** |
| Production | Healthy; fixes not yet deployed |

Once action 1 is done (about 2 minutes) and the admin password is changed, the local demo is ready to present, with or without internet.
