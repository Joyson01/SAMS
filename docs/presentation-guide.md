# SAMS: final presentation guide

Use this to prepare the talk, run the demo and answer viva questions. Every figure here comes from the implementation or from [testing-report.md](testing-report.md).

---

## 1. Introduction

SAMS (Smart Attendance Management System) is a web application that records lecture attendance and connects it to the class timetable, the student roster and a student portal. Attendance can be marked manually, from a live camera, from a classroom photo or from a recorded lecture video. Face recognition proposes matches. The rules for sessions, rosters, duplicates and corrections decide what is actually recorded.

## 2. Problem statement

- Roll call takes 5–10 minutes of every lecture, and proxy attendance is hard to spot.
- Paper registers are re-typed into spreadsheets, which causes errors and delays.
- Students only learn their attendance percentage at the end of term.
- Many face-attendance products are closed, cloud-hosted, and vague about how they store biometric data.

## 3. Proposed solution

A self-hosted system where every scheduled lecture becomes an **attendance session**, and every student on the roster ends the session with exactly **one record**. Staff choose the marking method that suits the room. Face recognition is an aid with a human check, never the only path. Students get a portal; administrators get the timetable, roster, accounts and reports in one place. Face data is encrypted, consented and removable.

## 4. Objectives

1. Reduce the time spent taking attendance.
2. Keep one auditable record per student per session.
3. Use recognition only where a person can verify it.
4. Give students real-time visibility of their attendance.
5. Protect personal and biometric data.
6. Run on an ordinary laptop (CPU only), even offline.

## 5. Technology stack and why

| Choice | Reason |
| --- | --- |
| **React + TypeScript + Vite** | Component reuse across five role workspaces; type checking catches API mismatches at build time; fast builds with code splitting |
| **FastAPI (Python)** | Python is where the face models live; async handling of many requests; automatic request validation and OpenAPI docs |
| **SQLAlchemy + Alembic** | The same code on SQLite (laptop) and PostgreSQL (server); versioned schema changes |
| **PostgreSQL in production** | Concurrent writes, robust backups; SQLite stays for single-machine demos |
| **InsightFace buffalo_l (SCRFD + ArcFace) on ONNX Runtime** | Accurate pretrained face models that run on a CPU; no training dataset needed |
| **bcrypt, JWT, Fernet** | Standard password hashing, stateless tokens with revocable sessions, authenticated encryption for templates |
| **Docker, Nginx, Cloudflare** | Reproducible deployment with HTTPS at the edge |

## 6. System architecture

Browser (React SPA, camera) → REST/WebSocket with a JWT → FastAPI routers (role and class-scope checks) → services (attendance, academics, portal, reports) → database. The recognition service keeps an in-memory gallery of decrypted templates and calls `ai_engine` (detection, alignment, embedding, matching, tracking). One backend worker is used because the gallery and live trackers live in memory. Diagram: [architecture.md](architecture.md).

## 7. Database architecture

41 tables in eight groups: identity, directory, academics, attendance, biometrics, marks, communication and legacy devices. The core chain is **class → timetable entry → attendance session → attendance record ← student**, and `UNIQUE (session_id, student_id)` makes duplicates impossible at the database level. Login accounts (`users`) are separate from roster records (`students`) and joined by `user_student_links`. Face templates (`face_profiles`) belong to students, are encrypted, and cascade when a student is deleted. Details: [database.md](database.md).

## 8. Face recognition methodology

1. **Enrollment**: consent, then guided poses. The server checks size, blur, brightness and head pose. A face that matches *another* student at ≥ 0.80 is rejected. Each pose is stored as an encrypted 512-value embedding.
2. **Detection**: SCRFD returns face boxes and five landmarks.
3. **Alignment**: a similarity transform maps the landmarks to a canonical 112×112 crop.
4. **Embedding**: ArcFace ResNet-50 produces a 512-value vector, normalised to length 1.
5. **Matching**: cosine similarity (a dot product of unit vectors) against the gallery, with an "unknown" outcome.
6. **Decision by path**:
   - **live**: tracked across frames; a student is marked only after at least 4 of a 7-frame window agree (75 % consistency);
   - **photo**: **verified** if ≥ 0.58 with a 0.05 margin over the runner-up, **needs review** between 0.40 and 0.58, otherwise **unknown**; staff confirm before saving;
   - **video**: seen in ≥ 2 sampled frames (or ≥ 0.65) and on the session roster.

**Limitations to state openly:** the models are pretrained, not trained by us. Similarity is not a probability. No classroom accuracy figure has been measured. Still-photo matching has no reliable liveness check. Small or turned-away faces are missed.

## 9. Key features

Timetable-driven sessions · four marking methods · duplicate-proof records · audited corrections and student correction requests · CSV, Excel and PDF reports · student portal with attendance target calculator · teacher dashboard and teaching logbook · marks and marksheets · class space and WhatsCat messaging · consented, encrypted, withdrawable face data · light and dark themes, phone layouts.

## 10. Security mechanisms

bcrypt passwords · JWT access tokens (8 h) and revocable refresh sessions · five roles enforced by the API · teachers limited to assigned classes · students limited to their own data · per-IP rate limits in production · CORS allowlist · HSTS and CSP headers · encrypted biometric templates never returned by the API · audit log of sign-ins, overrides and biometric actions · production refuses weak secrets and the default admin password.

## 11. Advantages over traditional attendance

| Traditional | SAMS |
| --- | --- |
| Roll call takes lecture time | Photo or camera marking in seconds; manual is still available |
| Proxy attendance easy | Face match plus multi-frame or staff verification |
| Re-typing registers | Data goes straight into the database; reports in one click |
| Percentages known late | Students see live percentages and a target calculator |
| Corrections are informal | Requests, review and an audit trail |
| Duplicates and conflicts | One record per student per session, enforced by the database |

## 12. Actual test results (8 December 2026)

- **270** backend tests passed; **4** frontend tests passed; TypeScript 0 errors; production build OK.
- Migration round-trip passed; `npm audit` and `pip-audit` found no known vulnerabilities.
- Browser audit: **62 pages, 5 roles, 7 screen widths, 0 errors, 0 layout overflows**.
- On a copy of the real TE-B data: roster of **66**; a duplicate mark created no second record; closing produced **1 present + 65 absent = 66**; data persisted after a restart; students got **403** on all staff endpoints and on other students' data.
- Synthetic-face smoke test: live verification moved from *verifying* to *verified* after 4 frames; an unknown face stayed unknown.
- **Not measured:** real-world recognition accuracy. Don't quote a percentage.

## 13. Technical challenges

- **Open-set recognition**: deciding "unknown" instead of always picking the nearest student, solved with thresholds plus a margin between the top two candidates.
- **False marks from single frames**: solved with tracking and temporal verification for live video, and human review for photos.
- **One codebase, two databases**: SQLite for laptops and PostgreSQL for the server. The audit found one module that ignored this (video attendance) and fixed it.
- **Biometric privacy**: encryption at rest, a consent gate, withdrawal, no image retention.
- **Concurrency**: a session lock plus a unique constraint stops two paths from marking the same student twice.
- **Responsive UI across five roles**: verified automatically at seven widths.

## 14. Limitations

No measured accuracy · no robust liveness for photos · lighting, occlusion and small faces · one backend worker (in-memory gallery) · SQLite is single-machine · physical cameras were tested manually only.

## 15. Future scope

Calibrate thresholds on a consented local test set and publish error rates · active liveness (blink or turn) · a shared cache to scale past one worker · low-attendance notifications · an offline mobile capture app with sync · guardian view.

## 16. Conclusion

SAMS turns attendance into a reliable, auditable record tied to the timetable. It uses face recognition where it saves time and keeps a person in the loop where it could be wrong. It's tested end to end, documented, deployed over HTTPS, and runs offline for demonstrations.

---

## 17. Five-minute presentation script

**0:00–0:40, the problem.** "Every lecture loses minutes to roll call, registers get re-typed, and students find out their attendance too late. Proxy attendance is easy. We wanted attendance that is fast, accurate and accountable."

**0:40–1:30, the solution.** "SAMS links the timetable, the roster and attendance. Each lecture becomes a session, and each student ends it with exactly one record. Teachers mark manually, by live camera, from a class photo or from a recorded video. Recognition only *proposes*; verification rules or the teacher *decide*."

**1:30–2:30, architecture.** "A React and TypeScript front end talks to a FastAPI back end over JWT-secured REST. SQLAlchemy stores data in SQLite on a laptop or PostgreSQL in production. The face pipeline uses InsightFace: SCRFD detects faces, we align them, ArcFace produces a 512-number embedding, and we compare embeddings by cosine similarity."

**2:30–3:30, trust and privacy.** "A similarity score isn't a probability, so we add rules: live video needs 4 of 7 frames to agree; photos are split into verified, needs-review and unknown, and the teacher confirms. Templates are encrypted, students give consent and can withdraw, and every correction is audited."

**3:30–4:30, results.** "270 backend tests and a 62-page browser audit across five roles pass. On our real TE-B roster, a closed session gave exactly 66 records with no duplicates, and students couldn't reach anyone else's data. We haven't measured classroom accuracy yet, which is our next step."

**4:30–5:00, close.** "SAMS saves lecture time, makes attendance auditable and gives students visibility, while handling biometric data responsibly. Let me show you."

## 18. Ten-minute demonstration

**Before the session.** Complete the approval actions in [final-audit-report.md](final-audit-report.md#actions-requiring-your-approval), at least switching the local app to the real roster and changing the admin password. Then:

- run `./start.sh` and confirm `http://localhost:8000/health` shows `gallery_size: 10`;
- open two browser windows: a normal one for admin/teacher and a private one for the student;
- check the webcam works at `http://localhost:5173` (localhost is allowed to use the camera);
- keep [the production health URL](https://sams.joyson01.me/health) in a tab as backup proof that it's deployed.

| Time | Role | Steps | What to point out |
| --- | --- | --- | --- |
| 0:00 | Admin | Sign in → **Dashboard** | Totals come from the database |
| 0:45 | Admin | **Students** → filter TE-B | 66 real roster records; batches B1/B2 |
| 1:30 | Admin | **Timetable** → TE-B week | Lab batches, rooms; sessions come from these slots |
| 2:15 | Admin | **User accounts** → create a Faculty account → **Teacher profiles** → assign TE-B | Role-based access is configured, not hard-coded |
| 3:15 | Teacher | Sign in as the new teacher → **Overview**, **My classes** | Sees only TE-B |
| 4:00 | Teacher | **Attendance sessions** → create a session for today's TE-B slot → Start | Roster shows 66 |
| 4:45 | Teacher | Mark two students manually; mark one again | Still one record: duplicates are impossible |
| 5:30 | Teacher | **Live attendance** → choose the session → face the camera as `224joyson2002` | Status moves from *verifying* to *verified* after several frames, then marked present |
| 6:45 | Teacher | Override one record to Absent with a reason | Audited correction |
| 7:15 | Teacher | **Close** the session → **Attendance reports** → export PDF/Excel | Unmarked students became Absent; exports work |
| 8:15 | Student | Private window: sign in as `224joyson2002` → **Overview** → **Attendance** | Own record and percentage; target calculator |
| 9:00 | Student | **My profile** → face status, **Test recognition**, withdrawal option | Consent and control over biometric data |
| 9:30 | Admin | **Audit logs** | The override and sign-ins are recorded |

**If the camera fails:** say so, mark manually, and show the photo-attendance review screen instead. That's exactly the fallback the design intends.

**If the network fails:** everything above runs on localhost.

**Fully fictional backup demo:** `python -m scripts.submission_demo` starts a temporary database on port 8021 with fictional teacher and student accounts (`demo3001`, `demo2002`, `demo2003`; password = the last 4 digits). It has no face recognition and never mixes with the real data.

---

## 19. Viva questions and answers

**Project and design**

1. **What problem does SAMS solve?** Time lost to roll call, manual register errors, proxy attendance and students' late visibility of their attendance, while keeping attendance auditable.
2. **Why a web app rather than a mobile app?** One codebase serves staff laptops and student phones. The browser camera API is enough for capture, and responsive layouts were verified from 320 to 1920 px.
3. **What is an attendance session?** One real occurrence of a lecture (class, subject, room, date, time) that collects one record per roster student. It's separate from the timetable slot it came from.
4. **How do you prevent duplicate attendance?** In the database, `UNIQUE (session_id, student_id)` on `attendance_records`. In the service, marking locks the session and updates the existing row instead of inserting. Tested: marking twice leaves one record.
5. **What happens when a session closes?** Every roster student without a record gets ABSENT, so the session always ends with one record per student (66 for TE-B).
6. **How are corrections handled?** Staff override a record with a reason, which writes a `MANUAL_OVERRIDE` audit entry. Students can request a correction, which an administrator approves or rejects.
7. **Why separate users from students?** A roster record exists before any login. Linking (`user_student_links`) lets an administrator control who can see which record, and a student can be on the roster without an account.

**Face recognition**

8. **Which models do you use?** InsightFace's pretrained `buffalo_l`: SCRFD for detection and an ArcFace ResNet-50 for 512-dimensional embeddings, run with ONNX Runtime on the CPU.
9. **Did you train the model?** No. We use pretrained weights. Enrollment stores reference embeddings; it doesn't change the network.
10. **What is an embedding?** A 512-number vector representing a face. Faces of the same person should be close together in that space. The individual numbers have no human meaning.
11. **How do you compare faces?** Both vectors are L2-normalised, so cosine similarity is their dot product (−1 to 1). Higher means more similar.
12. **Is a similarity of 0.8 an 80 % chance it's that person?** No. Similarity isn't a calibrated probability. That's why we use thresholds, margins, multiple frames and human review.
13. **What thresholds do you use?** Photos: verified at ≥ 0.58 with a 0.05 lead over the runner-up, review between 0.40 and 0.58, unknown below. Enrollment rejects a face that matches another student at ≥ 0.80. All are configurable in `.env`.
14. **How do you handle someone who isn't enrolled?** It's open-set recognition: if the best score is under the lower threshold, the face is "unknown" and nothing is marked.
15. **Why use multiple frames in live mode?** A single blurred or angled frame can be wrong. A track must agree in at least 4 of 7 recent frames (75 %) before the student is marked.
16. **What does alignment do?** It uses the five landmarks and a similarity transform (scale, rotation, translation) to produce a standard 112×112 crop, so the embedding sees faces in a consistent pose.
17. **How does multi-face handling work?** Each detected face is matched separately. One student can't be assigned to two faces in the same photo, and each student gets at most one record.
18. **What about spoofing with a printed photo?** There are heuristic texture checks, but no proven liveness defence. We say this openly; the human review and manual fallback cover it.
19. **What is your accuracy?** We haven't measured classroom accuracy on labelled local data, so we don't claim a number. Upstream benchmark figures aren't our results. Measuring this is future work.
20. **What affects recognition quality?** Face size, blur, lighting, head angle, occlusion such as masks or hands, and camera resolution. Enrollment checks quality and pose to reduce this.

**Security and privacy**

21. **How are passwords stored?** As bcrypt hashes with salt, never in plaintext. New passwords need 8+ characters with a letter and a digit.
22. **How does authentication work?** Login returns a short-lived access token (JWT, 8 h) and a refresh token tied to a revocable server-side session. Logout or a password reset revokes it.
23. **How is authorization enforced?** On the server for every route: five roles; teachers only for assigned classes; students only for their own records. Probes against real data confirmed 403s.
24. **How is face data protected?** Embeddings are encrypted with Fernet (AES plus HMAC) using a dedicated key, never returned by the API, and enrollment photos aren't stored. Consent is recorded, and students can delete their data.
25. **What if the database leaks?** Passwords are bcrypt hashes, and face templates are unreadable without the separately stored `BIOMETRIC_KEY`.
26. **How do you stop brute-force logins?** Per-IP rate limits on login in production (HTTP 429 with Retry-After) and bcrypt's slow hashing. Strong passwords are still required.
27. **Is SQL injection possible?** Queries use the SQLAlchemy ORM with bound parameters. A test search of `' OR 1=1 --` returned no results, because it's treated as text.

**Engineering**

28. **Why FastAPI?** Async I/O, automatic validation with Pydantic, generated OpenAPI docs, and it's Python, which the face libraries need.
29. **Why SQLite and PostgreSQL?** SQLite needs no setup for a laptop or offline demo. PostgreSQL handles concurrent users in production. SQLAlchemy lets the same code run on both.
30. **How do you manage schema changes?** With Alembic migrations (head `20261210_teacher_ids_media`). A round-trip script upgrades, downgrades and re-upgrades a scratch database to prove each migration is reversible.
31. **Why only one backend worker?** The decrypted face gallery, the live trackers and the rate-limit counters are kept in memory. Several workers would each hold a different copy.
32. **How did you test it?** 270 automated backend tests (in-memory DB), frontend unit tests, a TypeScript build, a migration round-trip, an HTTP smoke test with synthetic faces, a Playwright audit of 62 pages × 7 widths, dependency audits, and API probes against a copy of the real roster.
33. **What bug did your final audit find?** Video attendance wrote to a hard-coded local SQLite file instead of the configured database, so it couldn't work in production (PostgreSQL), and it could mark students from other classes. It now uses the attendance service and the session roster, with a regression test.
34. **How is it deployed?** On PostgreSQL behind Cloudflare HTTPS at sams.joyson01.me with a Let's Encrypt certificate and HSTS. Docker Compose with Nginx, or systemd, is documented.
35. **What would you improve first?** Measure recognition accuracy on consented local data and tune the thresholds; add active liveness; move in-memory state to a shared store so the backend can scale.
