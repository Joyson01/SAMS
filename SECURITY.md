# Security policy

SAMS stores student records, attendance history and encrypted face templates. This page describes the controls that exist in the code, how to configure them, and the known gaps.

## Reporting a vulnerability

Do not open a public issue. Use **GitHub → Security → Report a vulnerability** on the repository to send a private advisory. Include the affected route or file, steps to reproduce on a local or test instance, and the impact. Never test against the live deployment with real student accounts.

## Controls in the code

| Area | Control | Where |
| --- | --- | --- |
| Passwords | bcrypt hashes. New and changed passwords need 8–128 characters with a letter and a digit, at most 72 UTF-8 bytes. | `backend/app/core/security.py`, `backend/app/schemas/auth.py` |
| Sessions | HS256 access tokens (8 h) and refresh tokens (7 days) tied to a revocable `auth_sessions` row. Logout and password resets revoke sessions. | `backend/app/services/auth_service.py` |
| Roles | `ADMIN`, `HOD`, `FACULTY`, `OPERATOR`, `STUDENT`. Staff routes reject students. Faculty access is limited to assigned classes. Students read their own data only through `/auth/my-attendance`, `/student-portal/*` and `/student-profiles/me`. | `backend/app/core/security.py`, `backend/app/core/teacher_access.py` |
| Rate limits (production) | Per-IP token buckets for login, registration, live recognition, photo and video uploads, and chat files. Throttled requests get HTTP 429 with `Retry-After`. | `backend/app/core/rate_limit.py` |
| CORS | Explicit origin allowlist, no credentialed cross-origin requests. Leave empty for same-origin hosting. | `BACKEND_CORS_ORIGINS` |
| Headers (production) | HSTS, `X-Content-Type-Options`, `Referrer-Policy`, and a CSP limiting framing, `base-uri` and plugins on HTML responses. | `backend/app/main.py`, `infra/nginx/nginx.conf` |
| API docs | `/api/v1/docs` and `/openapi.json` are off in production unless `ENABLE_API_DOCS=true`. | `backend/app/core/config.py` |
| SQL | SQLAlchemy ORM and bound parameters. The only formatted SQL is the development schema patcher, which uses constant table and column names. | `backend/app/database/session.py` |
| Uploads | Size limits per route, image decoding before use, extension allowlist for video, and server-generated file names. Annotated outputs require authentication. | `backend/app/api/v1/media_attendance.py`, `backend/app/main.py` |
| Audit | Sign-ins, failed sign-ins, manual overrides, biometric consent and enrollment actions are written to `audit_logs`. The table is append-only by convention, not tamper-proof. | `backend/app/services/audit_service.py` |
| Secrets | `SECRET_KEY` must be at least 32 characters, and the development default is rejected in production. `.env`, databases, key files and uploads are in `.gitignore`. | `backend/app/core/config.py`, `.gitignore` |

## Biometric data

- **What is stored.** A 512-value face embedding per accepted pose (`face_profiles.embedding_data`), encrypted with Fernet (AES-128-CBC with HMAC-SHA256). Enrollment photos are not kept by default.
- **Key.** `BIOMETRIC_KEY` in production. In development only, a key file is created at `data/.biometric.key`. **Back the key up with the database: templates cannot be decrypted without it.**
- **Exposure.** No API returns embeddings or enrollment photos. The student "check face match" endpoint compares only against the student's own class and returns names and scores.
- **Consent and withdrawal.** Students record consent before enrolling (`student_profile_extensions.biometric_consent_at`). `DELETE /student-profiles/me/biometric` removes the student's templates. Administrators can remove a student's face data from Face enrollment.
- **Attendance media.** `attendance_media` keeps hashes, capture metadata and the capture-time check for photos and videos used as evidence. GPS presence is recorded as yes/no; coordinates are never stored or returned. Overrides of mismatched media are written to the audit log with the reason.
- **Retention.** Templates stay until withdrawn or removed. Classroom photos used for photo attendance are processed in memory. The admin diagnostic upload no longer keeps a copy of the photo.

See [docs/BIOMETRIC_STORAGE.md](docs/BIOMETRIC_STORAGE.md) for the encryption migration tool.

## Deployment checklist

1. Set `ENVIRONMENT=production`, a random `SECRET_KEY` (`python -c "import secrets; print(secrets.token_urlsafe(48))"`), `BIOMETRIC_KEY`, `DATABASE_URL` and `BOOTSTRAP_TOKEN`.
2. Serve over HTTPS only. Behind Cloudflare, turn on **Always Use HTTPS** so `http://` requests redirect.
3. Run one backend worker as a non-root user. The recognition gallery and rate-limit buckets are in memory.
4. Keep `ENABLE_API_DOCS` unset in production.
5. Back up the database **and** `BIOMETRIC_KEY` together, and store them separately from the code.
6. Issue student passwords that meet the policy, and share them privately.

## Known gaps

These are open. See [docs/final-audit-report.md](docs/final-audit-report.md) for severity and status.

- Rate limits are per IP and in memory: students behind one campus NAT share a quota, and the limits reset on restart.
- Access and refresh tokens are kept in `sessionStorage`, so a successful XSS could read them. React escaping is the main defence; the CSP does not restrict scripts.
- Capture-time checks rely on file metadata, which can be edited, and on the original header the browser sends alongside a resized photo. They flag mistakes and visible misuse but cannot prove when a photo was taken. In-app webcam captures are labelled by the client and checked only against the server clock.
- Uploaded lecture videos are kept in `data/uploads/media/` until the job is deleted; there is no automatic retention period yet.
- Still-photo face matching has no reliable liveness check. Use reviewed or manual attendance when identity is uncertain.
- Audit logs are stored in the same database as the data they describe.
