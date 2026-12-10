# Testing report: 8 December 2026

Every result below was run on 8 December 2026 on Linux (Python 3.11.17, Node 22.22.1, CPU inference). Nothing is reported as passed unless it ran. Automated suites used in-memory or temporary databases with fictional faces. The checks on real data used a **scratch copy** of the TE-B roster database on a separate port (8010). Neither the live `data/sams_dev.db` nor the original roster file was written.

## Summary

| Check | Command | Result |
| --- | --- | --- |
| Backend unit + integration | `python -m pytest -q` | **270 passed**, 0 failed, 0 skipped (106 s). The baseline before fixes was 269 passed. |
| Frontend unit | `npm --prefix frontend test` | **4 passed** (3 files) |
| TypeScript | `npx tsc --noEmit` | **0 errors** |
| Production build | `npm --prefix frontend run build` | **Success**. One size warning for lazy-loaded chunks (`heic-to` 3.2 MB, PDF worker 1.3 MB). Neither is in the initial bundle (main entry 94 kB). |
| Migrations | `python -m scripts.check_migration_roundtrip` | **Pass**: `20261201_academic ⇄ 20261206_student_prn`, no pending autogenerate changes |
| HTTP smoke + synthetic face | `python -m scripts.smoke_test` | **PASS** (details below) |
| Browser audit, 5 roles × 7 widths | `python -m scripts.browser_workspace_audit` | **Pass**: 62 pages, 0 console errors, 0 failed requests, 0 horizontal overflow |
| npm dependencies | `npm audit` | **0 vulnerabilities** |
| Python dependencies | `pip-audit` on the installed environment (74 packages) | **No known vulnerabilities** |
| Python lint (pyflakes rules) | `ruff check --select F,E9` | 77 findings before the audit: 1 real bug (undefined `Any`, fixed); the rest are unused imports and variables |

## Real-data API checks (scratch copy, port 8010)

**Authentication and access control.** Every parameterless GET endpoint (47) was called without a token, as a student, and as an admin.

| Check | Expected | Result |
| --- | --- | --- |
| Admin login / wrong password / unknown user / malformed body | 200 / 401 / 401 / 422 | 200 / 401 / 401 / 422 |
| Real student login (`224joyson2002`) | 200 | 200 |
| Forged JWT | 401 | 401 |
| Unauthenticated GETs | 401 except health, ping, setup-status | Only `/health`, `/ping` and `/auth/setup-status` answered 200 |
| Server errors (admin or student) | none | 0 |
| Student → `/students`, `/auth/users`, `/audit-logs`, `/reports/summary`, `/students/stats`, `/student-portal/review`, `/attendance/sessions` | 403 | 403 on all 7 |
| Student → another student's `/attendance/students/{id}`, `/students/{id}`, `/semester-results/students/{id}`, `/students/{id}/enroll/status` | 403 | 403 on all 4 |
| Student deletes a student / creates an admin | 403 | 403 / 403 |
| Search `' OR 1=1 --` | treated as text | 200, 0 results |
| CORS preflight from `https://evil.example` | not allowed | no `Access-Control-Allow-Origin` |

**Admin → teacher → student workflow.**

| Step | Result |
| --- | --- |
| Admin creates a FACULTY account | 201 |
| Teacher without an assignment creates a TE-B session / opens a TE-B student | 403 / 403 |
| Admin assigns TE-B; teacher opens the student | 200 / 200 |
| Teacher creates and starts a session | 201, 200; roster = **66** students |
| Mark student PRESENT twice | 200, 200 → **1** record (no duplicate) |
| Override a student to ABSENT | 200; `MANUAL_OVERRIDE` audit row written |
| Invalid status `TELEPORTED` / unknown student | 422 / 403 |
| Close session | 200 → **1 PRESENT + 65 ABSENT = 66** records (66 active TE-B students) |
| Student `/auth/my-attendance` | 200; shows the new session; contains no other student's ID |
| Student reads the session's records | 403 |
| Reports CSV / XLSX / PDF | 200 / 200 / 200 |
| **Restart backend**, reopen session | Persisted: 1 present, 65 absent, 66 enrolled |

**Face endpoints.**

| Input | Student `/student-portal/face/match` | Admin `/media-attendance/analyze-image` |
| --- | --- | --- |
| Grey image, no face | 200, `faces: []` | 200, `faces_detected: 0` |
| Not an image | 422 "Cannot decode image" | **was 500 → fixed to 422** |
| Empty file | **was 413 → fixed to 400** | 400 |
| Student calls the admin endpoint | n/a | 403 |

The scratch copy loaded **10 enrolled students** into the gallery with the roster's `biometric.key`, which confirms the encrypted templates decrypt. The wrong key decrypts 0 of 62.

## HTTP smoke test (disposable server, fictional faces)

- Bootstrap admin; public registration can't self-assign ADMIN.
- Enrollment of the synthetic face (FRONT pose only on this server).
- Live frames: `VERIFYING ×3 → VERIFIED ×5`; first PRESENT after 1.47 s.
- An unenrolled face is bucketed `UNKNOWN`.
- Close → statuses `PRESENT, ABSENT`; CSV export passes.

The similarity of 1.0 comes from reusing the enrollment image. **It is not an accuracy measurement.**

## Browser audit (disposable server, fictional accounts, system Chrome)

| Role | Pages | Overflow at 320–1920 px | Console / HTTP errors | LCP (lab) | CLS |
| --- | --- | --- | --- | --- | --- |
| Admin | 22 | 0 | 0 | 104 ms | 0.0002 |
| Faculty | 19 | 0 | 0 | 104 ms | 0.0002 |
| HOD | 3 | 0 | 0 | 100 ms | 0.0002 |
| Student | 10 | 0 | 0 | 104 ms | 0.0002 |
| Operator | 8 | 0 | 0 | 96 ms | 0.0002 |

The session-recovery check (backend unavailable during reload, then retry, then sign-out) passed. These are localhost lab numbers, not field measurements. The raw report is in `docs/browser-audit-2026-12-08.json`.

## Mobile uploads and detection speed (8 December 2026)

**Large phone photo, end to end.** Disposable server, fictional accounts, Chrome at 390 × 844 in phone emulation. The test file was a synthetic 28 MB, 6000 × 4500 JPEG.

| Flow | Before | After |
|---|---|---|
| WhatsCat attachment | rejected (over 10 MB) | sent as a resized JPEG |
| Profile picture | rejected (over 2 MB) | saved |
| Anonymous detection | rejected (over 15 MB), then 413 over 24 MP | resized to 5656 × 4242; 9.9 s on the server; no console errors |

**Detection benchmark.** SCRFD (buffalo_l) on CPU, 16 threads. Fictional fixture faces were pasted onto smooth backgrounds, 6 faces at each width; a face counts as found at IoU ≥ 0.4. Times are for a single run.

| Tile network size | 12 MP | 24 MP | Found, 18–160 px faces | Found, 16 px faces |
|---|---|---|---|---|
| 1280 (old) | 11.9 s | 26.1 s | 42/42 | 0/6 |
| 640 (new default) | 2.8 s | 5.5 s | 42/42 | 4/6 |

These are synthetic composites of two fictional identities. They show the speed difference, not classroom accuracy.

**ArcFace batching.** Embedding 60 crops took 2.07 s one at a time and 2.09 s as a batch, so it was not changed. The ONNX graph declares batch size 1.

## Upload hardening re-test (10 December 2026)

Run on the same machine after the upload, video-streaming and layout changes. Disposable servers and fictional accounts only; no real database was opened.

| Check | Command | Result |
| --- | --- | --- |
| Backend unit + integration | `python -m pytest -q` | **274 passed**, 0 failed (175 s). Includes 3 new tests for streamed video uploads (chunks ≤ 1 MiB; empty and oversized uploads leave no file). |
| Frontend unit | `npx vitest run` | **15 passed**, including 3 new tests for reading picked files |
| TypeScript | `npx tsc --noEmit` | **0 errors** |
| Production build | `npm run build` | **Success** (same lazy-chunk size warning as above) |
| Browser audit, 5 roles × **9 widths** (320, 375, 390, 430, 768, 1024, 1280, 1440, 1920) | `CHROME_CHANNEL=chrome python -m scripts.browser_workspace_audit` | **Pass**: 62 pages, 0 horizontal overflow, 0 console errors, 0 failed requests |
| npm dependencies | `npm audit` | **0 vulnerabilities** |
| Python dependencies | `pip-audit` on the 74 installed packages | **No known vulnerabilities** |

**Chat upload flow** (`python -m scripts.browser_upload_e2e`), system Chrome with Playwright's *Pixel 7* emulation, then a 1440 px desktop window:

| Case | Result |
| --- | --- |
| PDF named `नोट्स – résumé (1).pdf` with an empty MIME type | Uploaded (201) and shown to the other student |
| 11 MB ZIP | Rejected in the browser before any request: "lecture-notes.zip is 11.0 MB. … other files must be 10 MB or less." |
| Empty file | "empty.txt is empty." |
| 31.9 MB, 6000 × 4000 JPEG | Resized in the browser and uploaded (201); 12.7–17.2 s end to end in two runs |
| Desktop drag-and-drop | Overlay shown; dropped file uploaded (201) |
| Console errors, page exceptions, unexpected HTTP errors | None |

**One outlier, not reproduced.** The first audit run, made while the full pytest suite was running on the same CPU, recorded admin CLS 0.40 and a 1.38 s slowest interaction. A per-page trace of all 22 admin pages (navigation plus the 9-width resize sweep) found no shift above 0.01. A second full audit run on an idle machine gave admin CLS 0.0002 and a 64 ms slowest interaction, the same as the other roles. The cause was not identified; CPU contention is the likely explanation but was not proven.

**Not tested here.** Firefox and Safari/WebKit: Playwright could not install them on this host (missing system libraries). No physical phone was used: all mobile results above are browser emulation. The Android "file becomes unreadable after picking" case cannot be reproduced in emulation; it is covered by a unit test with a file whose read fails, not by a real Google Drive file.

## Teacher IDs and capture-time checks (10 December 2026)

Disposable servers and in-memory databases with synthetic accounts and generated media only. The real `data/sams_dev.db` was backed up first (`data/backups/sams_dev-before-teacher-ids-20261210.db`, integrity check ok, row counts identical) and was not modified.

| Check | Command | Result |
| --- | --- | --- |
| Backend unit + integration | `python -m pytest -q` | **301 passed**, 0 failed (27 new in `test_media_verification.py`) |
| Migration round trip | `python -m scripts.check_migration_roundtrip` | **Pass**: `20261201_academic ⇄ 20261210_teacher_ids_media`, no pending autogenerate changes (SQLite only; PostgreSQL not rehearsed) |
| Frontend unit | `npx vitest run` | **18 passed** (3 new for the warning dialog) |
| TypeScript / build | `npx tsc --noEmit`, `npm run build` | 0 errors / success |
| Browser audit, 5 roles × 9 widths | `scripts.browser_workspace_audit` | **Pass**: 62 pages, 0 overflow, 0 console errors, 0 failed requests |
| Browser E2E | `python -m scripts.browser_verification_e2e` | **9/9 passed** (below) |

The new tests cover each status (including the spec example: a 14:35 photo for a 10:00–11:00 session gives "Captured 3 hours 35 minutes after the session ended."), UTC-offset conversion, conflicting and future timestamps, edited files, GPS never returned, live capture against the server clock, near-duplicate hashing, video container times with and without camera tags (real `ffmpeg` files), 409 without a reason, audited override, signed references bound to user and session, EXIF read from the original header of a resized upload, reuse across sessions, the legacy endpoint not marking unverified photos, the video `AWAITING_VERIFICATION` → override → processing flow, cancel and re-upload, duplicate video refusal, Teacher ID numbering and sign-in, reserved `TCH` usernames, audited profile edits, and LATE status using local time.

**Browser E2E** (system Chrome via Playwright; Pixel 7 emulation, then a 1440 px window): teacher created with Teacher ID TCH0001; signs in as `tch0001`; a photo taken 5 hours earlier opens the warning dialog ("Time mismatch", "4 hours 50 minutes before the session started"); override reason recorded; a photo taken now shows "Verified" with no dialog; a video without capture metadata waits for a decision and *Cancel upload* discards it; no console errors or unexpected HTTP errors. **Not tested:** physical phones, Safari/iOS, Firefox, real camera EXIF from specific phone models, and real WhatsApp-forwarded files.

## Production (read-only checks)

| Check | Result |
| --- | --- |
| `GET /health` | healthy · production · PostgreSQL connected (1.4 ms) · AI ready · gallery 10 |
| TLS | Let's Encrypt, valid until 20 February 2027; HSTS `max-age=31536000` |
| HTML headers | CSP, `nosniff` and `Referrer-Policy` present |
| `GET /api/v1/students` without a token | 401 |
| `/outputs/*` without a token | 401 |
| `http://` | **200, no redirect to HTTPS** (Cloudflare setting) |
| `/api/v1/docs` | **200, public** (fixed in code; takes effect on redeploy) |

## Not covered

- Physical webcam, phone cameras, lighting variation and real-person recognition accuracy need manual QA ([MANUAL_QA.md](MANUAL_QA.md)).
- The seven-pose enrollment with a real camera.
- PostgreSQL migration rehearsal (`check_migration_roundtrip --postgres` needs an empty scratch PostgreSQL).
- Windows and macOS startup.
- Load testing beyond the single-classroom workflow above.
