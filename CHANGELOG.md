# Changelog

## Unreleased

Final audit, 8 December 2026. See [docs/final-audit-report.md](docs/final-audit-report.md).

### Fixed

- **Late marking used the wrong timezone.** Lecture times are local (IST), but photo confirmation and live marking compared them as UTC, so in India a student confirmed 30 minutes late was still marked present (the cut-off was 5½ hours off). Times now go through `backend/app/core/clock.py`. Five tests that had copied the UTC assumption were corrected.
- **Video uploads over 30 seconds failed.** The browser client's default 30-second timeout also applied to lecture-video uploads. Video uploads now have no client timeout, show upload progress and can be cancelled.
- **Non-image files picked on a phone no longer fail after selection.** Files from Android document providers (Google Drive, Downloads) can become unreadable a moment after they are picked, so the upload failed with "Can't access file" or a network error. Chat now reads each picked or dropped file immediately, and if the phone refuses it, says so and suggests downloading the file first.
- **Recorded lecture videos are streamed to disk** in 1 MB chunks instead of being read whole into memory (up to 500 MB per upload). The OpenCV probe runs off the event loop.
- **nginx allowed only 46 MB on video uploads** although the backend accepts 500 MB. The two video routes now allow 510 MB with request buffering off and 10-minute timeouts; other routes keep their limits.
- **Video attendance now uses the configured database.** Marks go through the attendance service, so they land in PostgreSQL in production. Only students on the session roster are marked. Previously the job wrote to a hard-coded local SQLite file and could mark students from other classes.
- The direct SQLite helper follows `DATABASE_URL` and disables itself for PostgreSQL.
- The admin image diagnostic no longer saves a copy of every uploaded photo.
- A non-image upload to the diagnostic returns 422 instead of 500. Empty face images return 400 instead of 413.
- The student profile shows "Not provided" for empty fields instead of "Couldn't fetch".
- Missing `Any` import in the video pipeline.
- **Phone photos larger than 10 MB can be uploaded.** Chat and class-space attachments, profile pictures, anonymous detection and admin face enrollment now convert HEIC and resize large camera originals in the browser before checking the size limit. Previously they were rejected with "larger than 10 MB" (or 2 MB / 15 MB).
- Resized photos are rounded down to whole pixels, so a resized 24 MP photo no longer lands a few pixels over the server's 24-megapixel limit (413).

### Added

- **Capture-time checks for attendance photos and videos.** The server reads EXIF/XMP (photos) or QuickTime/MP4 tags via `ffprobe` (videos) and compares the capture time with the session window in `INSTITUTION_TIMEZONE` (tolerance `MEDIA_TIME_TOLERANCE_MINUTES`, default 5). Statuses: Verified, Time mismatch, Date mismatch, Metadata unavailable, Timezone uncertain, Metadata inconsistent, Live capture. Upload time and file-modification time are never used as the capture time.
- **Attendance verification warning** with *Cancel upload*, *Upload different file*, *Select different session* and *Request override*. An override needs a written reason (10+ characters); the reason, teacher, session, original metadata and server time are written to the audit log (`MEDIA_OVERRIDE`). Flagged videos wait in `AWAITING_VERIFICATION` and are not processed until someone decides.
- **Duplicate and reused media detection.** SHA-256 plus a 64-bit perceptual hash; a photo used in another session needs an override, the same video twice for one session is refused.
- `attendance_media` table (migration `20261210_teacher_ids_media`). GPS presence is recorded, coordinates never.
- **Teacher IDs** (TCH0001, …) for FACULTY and HOD accounts, usable at sign-in in any letter case. Staff profile fields: mobile number, designation, date of joining, last sign-in. Admins edit them under User accounts; changes are audited.
- Docker image installs `ffmpeg` and `exiftool`.
- Tests: `tests/integration/test_media_verification.py` (27), `frontend/src/features/media/MediaVerification.test.tsx` (3), `scripts/browser_verification_e2e.py` (browser).
- `CHAT_ATTACHMENT_MAX_MB` (default 10, max 24) sets the chat/notes file limit in the backend and the rate-limit middleware; `VITE_CHAT_ATTACHMENT_MAX_MB` sets the browser's copy. Error messages show the configured value.
- Drag and drop files onto an open chat on a computer, with a "Drop to attach" overlay. Uploads show a "Reading…" step, then progress per file.
- Clear messages for empty files and for files over the limit, naming the file and its size.
- `scripts/browser_upload_e2e.py`: browser test of the chat upload flow (Unicode file name with no MIME type, oversized, empty, ~30 MB phone photo, desktop drop).
- `CONTRIBUTING.md`; README sections on upload limits and phone upload troubleshooting.
- `ENABLE_API_DOCS` setting: interactive API docs are off by default in production.
- **Video face check for students.** *Test recognition* has a third option, **Video**: upload a clip (MP4 or WebM) or record up to 20 seconds in the browser. Up to 24 evenly spaced frames are checked against the student's class gallery, and the results show who matched, in how many frames, the best similarity and when they appeared. Frames are checked through the existing class-scoped endpoint; the video itself is not uploaded or stored, and attendance is not changed.
- Regression test for video attendance (roster scope, no duplicates, ORM path).
- `SECURITY.md` and new docs: `architecture.md`, `database.md`, `api.md`, `deployment.md`, `testing-report.md`, `presentation-guide.md`, `final-audit-report.md`.

### Changed

- The older auto-marking photo endpoints (`/media-attendance/image`, `/attendance/recognize-image`) only mark photos whose capture time needs no decision; otherwise they return the analysis and mark nothing. `/attendance/recognize-image` now checks the original upload, not its re-encoded copy.
- `POST /media-attendance/image/confirm` requires the signed capture-time check (`media`) for every photo used.
- Sign-in label: "Username, Teacher ID or email".
- **One full scan for uploaded photos in *Test recognition*.** The "Detailed scan for distant faces" checkbox is gone: every uploaded photo is resized to 2000 px and checked on the whole image plus overlapping tiles. On a synthetic test photo this found 7 faces in about 1.2 s, against 6 faces in 0.26 s for the old default (single run, CPU).
- The browser audit covers nine widths: 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920 px.
- `.gitignore` also excludes `logs/`, `outputs/` (face crops, demo builds), private keys and certificates.
- README rewritten to match the current implementation.
- The browser audit closes optional dialogs before navigating.
- **Sidebar order per role.** Admins and operators start at *Workspace → Dashboard*, faculty at *Teaching → Overview*, students at their portal. Previously the admin sidebar opened with the one-item *Teaching* section.
- **Account menu for every role.** Staff now get the same avatar menu as students: who is signed in, *My profile* (students and faculty), and *Sign out* with confirmation.
- **Actionable teaching dashboard.** Each count opens the page where the work is done (timetable, attendance sessions, logbook, marks), and pending counts above zero are highlighted. The date reads "Tuesday, December 8, 2026" like the admin dashboard.
- The logbook filters use two columns on phones.
- Removed 71 unused imports and empty f-strings in `backend/`, `scripts/` and `ai_engine/` (package `__init__` re-exports left alone).
- **Faster photo face detection.** Photo tiles run through SCRFD at their native 640 px instead of being upscaled to 1280 px (`PHOTO_TILE_DET_SIZE`, default 640). The full-image pass stays at 1280 px. On synthetic composites of the fictional test faces (42 faces, 18–160 px wide) on a 16-thread CPU: 12 MP 11.9 s → 2.8 s, 24 MP 26.1 s → 5.5 s, with 42/42 faces found by both settings. Set `PHOTO_TILE_DET_SIZE=1280` to restore the old behaviour.

## 1.1.0

- **WhatsCat.** Students can share files in groups they can post to. Staff create custom groups. Text, images, PDFs and supported Office documents have in-app previews, and the original file can be downloaded.
- **Attendance and timetable.** The student timetable has day and week views. Attendance uses clearer status labels and a date-driven week grid. Staff rosters and chat histories render long lists in smaller windows.
- **Workspace.** Light and dark themes have consistent surfaces and focus states. Long names wrap or expose their full text where space is limited. Mobile controls and the chat composer respect phone safe areas.
- **Performance and operations.** Route code loads on demand. The backend batches academic reads, aggregates attendance in SQL, reuses recognition models, reports database readiness, and logs request timings.
- **Testing.** Added fictional face fixtures for the full recognition suite and smoke scripts. The six-width Playwright audit uses synthetic campus data.
- **Migrations.** Alembic replays the complete schema on empty SQLite and PostgreSQL databases.
- **Production.** Added a Python lock, environment-only settings, HTTPS transport headers, and removed account and student identifiers from routine service logs.

See [verification and migration commands](README.md#verification-commands).
