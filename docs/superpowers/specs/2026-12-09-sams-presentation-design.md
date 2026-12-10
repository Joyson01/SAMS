# SAMS — 10-Slide Competition Presentation Design Specification

**Date:** 2026-12-09  
**Mode:** Blind Competition Mode (Strict Anonymity)  
**Target Formats:** Editable PowerPoint (`.pptx`), PDF (`.pdf`), and Companion Preparation Docs  
**Output Directory:** `outputs/presentation/`

---

## 1. Intent & Why

Create an Apple-keynote-caliber, technically rigorous **10-slide** presentation package for **SAMS — Smart Attendance Management System**, built for the Aavishkar Research Convention, engineering project exhibitions, and academic evaluations.

The presentation must convince engineering judges that SAMS is a working, security-conscious, institutional-grade system—not a toy facial-recognition script—through the arc:

> **Problem → Research Gap → Solution & Workflow → Architecture → AI Engine → Implemented UX → Innovation & Security → Validation → Impact, Live Demo & Future Scope → Conclusion & Q&A**

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Deliver a **strictly 10-slide** 16:9 widescreen editable `.pptx` and matching `.pdf` in `outputs/presentation/`.
- Embed comprehensive per-slide speaker notes in the `.pptx` AND deliver full companion files:
  - `outputs/presentation/SAMS_Presentation.pptx`
  - `outputs/presentation/SAMS_Presentation.pdf`
  - `outputs/presentation/SPEAKER_NOTES.md` (5-min + 10-min per-slide guidance, transitions, key technical points, slide-specific Q&A)
  - `outputs/presentation/SCRIPT_5MIN.md` (standalone 5-minute continuous speaking script with timing cues)
  - `outputs/presentation/JUDGE_QA.md` (35 probable judge questions with technically accurate answers + verified References, DB/API architecture summary, and Validation Evidence index)
  - `outputs/presentation/LIVE_DEMO_CHECKLIST.md` (step-by-step offline/local live demo checklist)
  - `outputs/presentation/BACKUP_DEMO_PLAN.md` (camera-failure, lighting-failure, and runtime fallback plan with embedded still sequence)
- Capture fresh, populated, privacy-safe SAMS application screenshots from an isolated disposable synthetic server (`tests/fixtures/synthetic_faces_*.jpg` + fictional `CSE-4A` academic data) so UI screens look realistic without exposing private data.
- Render architectural diagrams, CV pipeline visuals, and benchmark charts at crisp 300-DPI resolution while keeping all slide headings, text, badges, tables, and notes natively editable in `python-pptx`.

### Non-Goals
- Do **not** modify SAMS application code, database schema, `data/sams_dev.db`, or live production deployment.
- Do **not** overwrite or remove existing presentation files in `docs/` or `scripts/` (`docs/SAMS-presentation.pptx`, `scripts/build_presentation.py`, `docs/presentation-guide.md`); all new 10-slide blind-mode deliverables and assets live cleanly in `outputs/presentation/` (with build scripts/intermediate renders in `outputs/presentation/_build/` or scratch).
- Do **not** add an in-deck Appendix beyond the 10 slides (supplementary evidence, DB/API tables, and citations live in `JUDGE_QA.md` so the presentation stays strictly **10 slides**).
- Do **not** commit to Git (repository `.git` pointer is detached in this release checkout).

### Anti-Goals (Strict Prohibitions)
- **Zero anonymity leaks:** No institute name (*St. John College of Engineering and Management*), no team/developer names (*Joyson*, etc.), no `sams.joyson01.me` URLs or QR codes, and no real student names (`TE-B` roster names) anywhere in slides, screenshots, diagrams, browser bars, speaker notes, or companion documents.
- **Zero fabricated metrics:** Never invent accuracy %, FAR/FRR, participant trials, or unsupported claims (liveness immunity, encryption claims beyond Fernet templates, regulatory compliance).
- **Zero stale documentation figures:** Ignore outdated `docs/FACE_RECOGNITION.md` values (`>= 0.65`, `3 of 5` frames, unverified anti-spoofing claims); use only current verified source values.

---

## 3. Hard Technical & Factual Ground Truth (Verified from Source)

Every claim in the deck and companion docs must match these codebase-verified facts:

| Domain | Verified Fact |
|---|---|
| **Frontend** | React 18.3.1, TypeScript 5.6.3, Vite 6.4.6, Tailwind CSS 3.4.13, Lucide icons, Inter Variable font |
| **Backend** | Python 3.11, FastAPI 0.165.2, Pydantic 2.14.4, Uvicorn 0.55.0 (single worker due to in-memory gallery/trackers/rate-limits), 176 REST API operations across 25 route groups + WebSocket |
| **Persistence** | SQLAlchemy 2.1.10 (async), Alembic 1.20.1 (`head: 20261206_student_prn`), 41 tables across 8 groups (`UNIQUE(session_id, student_id)` on `attendance_records`, 127 indexes), SQLite (`aiosqlite`) dev / PostgreSQL (`asyncpg`) prod |
| **Detection & Alignment** | InsightFace `buffalo_l` (`insightface 2.1`, `onnxruntime 1.32.0` `CPUExecutionProvider`): **SCRFD** detector returning bounding boxes + 5 facial landmarks + IoU NMS (`0.40`), followed by Umeyama 5-point similarity transform (`FaceAligner`) to canonical `112×112` crop |
| **Recognition & Matching** | Pretrained **ArcFace ResNet-50** (`w600k_r50.onnx`) extracting 512-d float32 L2-normalized embeddings; vectorized BLAS cosine similarity (`matmul(q, gallery.T)`) with open-set unknown state and top-2 ambiguity margin (`0.05`) |
| **Path Thresholds** | **Photo Review (`PhotoDetector` + `photo_matcher`):** tiled detection (`640×640` tiles, `0.20` overlap), `VERIFIED >= 0.58` (with `0.05` margin), `NEEDS_REVIEW 0.40–0.58` (or close runner-up/quality flag), `UNKNOWN < 0.40`; explicit staff confirmation required before saving. **Live Stream (`VectorMatcher` + `ByteFaceTracker` + `TemporalVerifier` + `TrackIdentityCache`):** `known=0.50`, `uncertain=0.35`, `margin=0.05`, sliding window `7`, min `4` valid frames at `75%` consistency, revalidation every `30` frames / `30s`. **Video Job:** background worker, `>= 2` sampled frames (or `>= 0.65`), strictly roster-scoped. **Enrollment:** 7 guided poses (`FRONT, LEFT_15, RIGHT_15, TILT_UP, TILT_DOWN, ROLL_RIGHT, BACKUP_FRONT`), quality/pose gates (min size `40px`, Laplacian sharpness `50`, brightness `40–230`, yaw/pitch/roll bounds), cross-student duplicate rejection at cosine similarity `>= 0.80` |
| **Security & Biometrics** | `bcrypt` password hashing (8–128 chars, letter + digit, <=72 UTF-8 bytes); HS256 JWT access (`8h`) + refresh (`7d`) backed by revocable `auth_sessions`; 5 server-enforced roles (`ADMIN`, `HOD`, `FACULTY`, `OPERATOR`, `STUDENT`) + teacher class-scoping; `face_profiles.embedding_data` encrypted at rest with **Fernet** (AES-128-CBC + HMAC-SHA256) via `BIOMETRIC_KEY`; consent timestamp (`biometric_consent_at`), student self-withdrawal (`DELETE /student-profiles/me/biometric`), no enrollment photos kept on disk; append-only `audit_logs`; production HSTS, CSP, `nosniff`, `Referrer-Policy`, per-IP token-bucket rate limits, API docs disabled by default (`ENABLE_API_DOCS`); CSV formula-injection escaping (`spreadsheet_cell`) |
| **Testing & Validation** | Dec 8, 2026 suite: **270/270** backend pytest tests passed (`106s`, in-memory DB); **4/4** frontend Vitest tests; **0** TypeScript errors; production bundle build OK (`94 kB` main entry); Alembic migration round-trip pass; `npm audit` & `pip-audit` (74 packages) 0 known vulnerabilities; Playwright browser audit across **62 pages × 5 roles × 7 widths (320–1920 px)** = **0 console errors, 0 failed requests, 0 horizontal overflow** (lab LCP ~96–104 ms, CLS 0.0002); **66-student department cohort probe** (roster=66, duplicate mark created 0 duplicates, session close = 1 present + 65 absent = 66, restart persistence, student 403 across all staff/peer routes, `' OR 1=1 --` safely escaped); **SCRFD tile benchmark** (16 CPU threads, synthetic composite): `640` tile size took **2.8 s** (12 MP) / **5.5 s** (24 MP) vs `1280` **11.9 s** / **26.1 s**, finding `42/42` faces `18–160 px` and `4/6` `16 px` faces; synthetic live smoke test moved `VERIFYING ×3 → VERIFIED ×5` with first PRESENT mark in **1.47 s** and kept unknown face `UNKNOWN` |
| **Explicit Limitations** | **No classroom recognition accuracy benchmark measured yet**; **still-photo matching has no reliable liveness/anti-spoofing defense** (heuristic FFT moiré + YCrCb chromaticity check exists only for live/enrollment quality gating, not proven spoof immunity); pretrained weights (not trained in-house); single-worker backend due to in-memory gallery/state; `sessionStorage` JWT storage; physical webcams tested manually |

---

## 4. Chosen Approach & Design System

- **Build Approach (Selected):** **Hybrid Native `python-pptx` + High-DPI Rendered Visuals**.
  - All slide layouts, typography, cards, tables, and embedded speaker notes are built natively in `python-pptx` (100% editable in PowerPoint / Keynote / LibreOffice).
  - Multi-layer architecture diagrams, CV pipeline flows, and SCRFD benchmark charts are authored cleanly via HTML/SVG and rasterized at 2×/300-DPI PNG via headless Chrome (`playwright`) so connectors, math notation, and crisp typography never drift across presentation viewers.
  - Populated, privacy-safe application screenshots are captured via Playwright from an isolated disposable SAMS instance using `tests/fixtures/synthetic_faces_*.jpg` + fictional `CSE-4A` dataset (`data/sams_dev.db` untouched), framed in minimal browser bezels (`sams.local/workspace`).
- **Visual Design System:**
  - **Slide Size:** 16:9 widescreen (`13.333 in × 7.5 in`).
  - **Backgrounds:** Crisp white (`#FFFFFF`), off-white surface (`#F8FAFC`), and deep navy (`#0F172A`) for hero Title (Slide 1) and Conclusion/Q&A (Slide 10) bookends.
  - **Palette:** Primary `#0F172A`, Accent `#2563EB`, Secondary Accent `#14B8A6`, Border `#E2E8F0`, Muted Ink `#475569`, Soft Blue Tint `#EFF6FF`, Soft Teal Tint `#F0FDFA`, Semantic Warning Amber `#D97706`, Semantic Danger Red `#DC2626`.
  - **Typography (Environment-Verified):** `Inter` and `Inter Display` are installed on the Linux host (verified via `fc-list`) alongside `DejaVu Sans Mono`, guaranteeing matching typography between `.pptx` and LibreOffice `.pdf` exports.
  - **Screenshots Mode:** Capture **light-mode** UI screenshots from the isolated disposable SAMS instance (matching the clean white/off-white Apple-keynote deck aesthetic while preserving `#131716` dark camera canvas where the app enforces it).
  - **Keynote Discipline:** One primary message per slide, generous whitespace, scannable visual cards/matrices instead of prose paragraphs, subtle consistent header eyebrow + takeaway headline + page footer (`[Blind Entry]` · slide number).

---

## 5. Ten-Slide Architecture

1. **Slide 1 — Title (Deep Navy `#0F172A` Hero):**
   - **SAMS — Smart Attendance Management System**
   - Tagline: *Intelligent Attendance. Smarter Institutions.*
   - Subtitle: *An AI-assisted, human-verified academic attendance platform.*
   - Blind metadata badge: `[Competition Entry Code]` · Domain: Artificial Intelligence, Computer Vision & Educational Technology · Computer Engineering.
   - Visual: Clean hero preview combining SAMS dashboard card + face bounding-box recognition overlay (`tests/fixtures/synthetic_faces_group.jpg`).

2. **Slide 2 — The Problem & Research Gap (White `#FFFFFF`):**
   - Opening question: *"Why are we still spending valuable classroom time recording attendance manually?"*
   - Top visual strip (6 compact icon cards): Time-consuming roll calls (5–10 min/lecture), Proxy attendance, Manual transcription errors, Fragmented academic records, Administrative overhead, Delayed student visibility.
   - Bottom focal element: **5-System Comparison Matrix** (Paper Register, RFID / ID Cards, Fingerprint Biometrics, Standalone Facial Recognition, **SAMS**) across 5 columns: *Contactless*, *Identity Confidence*, *Timetable & Roster Link*, *Human Verification*, *Biometric Privacy Control*.

3. **Slide 3 — Introducing SAMS & Core Objectives (Off-White `#F8FAFC`):**
   - Headline: *"One intelligent platform. A complete attendance workflow."*
   - Left column: Clean ecosystem diagram showing the 6 interconnected entities (Students, Faculty, Administrators, AI Recognition Engine, Academic Database, Attendance Management) + **6 iconified engineering objectives** (save lecture time, eliminate duplicates/proxies, schedule-linked sessions, faculty accountability, real-time student visibility, responsible biometric protection).
   - Right column: Browser-framed real screenshot of the populated SAMS Dashboard (`sams.local/dashboard`).

4. **Slide 4 — How SAMS Works & System Architecture (White `#FFFFFF`):**
   - Top strip: **Horizontal 8-step Workflow Diagram** visually separated into **Automated AI Processing** (`Enrollment → Camera/Photo Input → SCRFD Face Detection → 5-Pt Alignment → ArcFace 512-d → Cosine Matching`) and **Human Decision & Persistence** (`Attendance Candidate / Bucket → Faculty Verification → Single DB Record`).
   - Bottom main visual: **Multilayer System Architecture Diagram** showing exact verified stack: Presentation Layer (React 18, TS, Tailwind, `getUserMedia`) → FastAPI REST + WebSocket (`176` routes, JWT + 5-role RBAC + Rate Limits) → Business Services + In-Memory Gallery/Trackers (`1` worker) → `ai_engine` (`ONNX Runtime CPU`) → SQLAlchemy 2 Async / Alembic (`41` tables, `SQLite` dev / `PostgreSQL` prod) & Docker/Nginx/HTTPS deployment.

5. **Slide 5 — AI & Computer Vision Engine (Off-White `#F8FAFC`):**
   - Strongest technical slide. Headline: *"Open-set facial recognition engineered for classroom uncertainty."*
   - Top pipeline graphic: `Input Image / Frame → SCRFD (boxes + 5 landmarks + IoU NMS 0.40) → Quality & Pose Gate (blur, brightness, size >=40px, yaw/pitch/roll) → Umeyama 112×112 Crop → Pretrained ArcFace ResNet-50 (w600k_r50.onnx) → 512-d L2-Normalized Vector → Cosine Dot Product vs Gallery`.
   - Bottom 3 structured technical cards:
     - **Decision Thresholds & Margin:** Photo buckets (`>= 0.58` Verified with `0.05` top-2 margin; `0.40–0.58` Needs Review; `< 0.40` Unknown); Live tracking (`known 0.50`, `uncertain 0.35`, `margin 0.05` + ByteTrack + `4/7` frames at `75%`); Enrollment duplicate rejection (`>= 0.80`).
     - **Unknown & Uncertain Handling:** Similarity is *not* probability; open-set rejection prevents forced matches; duplicate-in-frame protection ensures one student cannot be marked twice or claim two faces.
     - **Verified Model Limits:** Pretrained InsightFace `buffalo_l` (not trained in-house); sensitive to small/backlit/occluded faces; **still-photo path lacks reliable anti-spoofing**.

6. **Slide 6 — Implemented Platform & Role-Based UX (White `#FFFFFF`):**
   - Headline: *"Built for real institutional workflows across five roles."*
   - Premium **Bento Grid** featuring 4–5 crisp browser-framed screenshots from the disposable synthetic SAMS instance (zero private student data):
     1. **Admin / Operator Dashboard & Reports** (KPIs, attendance trend, CSV/XLSX/PDF export)
     2. **Faculty Photo Attendance Review** (`VERIFIED` / `NEEDS_REVIEW` / `UNKNOWN` buckets on synthetic group image)
     3. **Guided 7-Pose Face Enrollment** (real-time pose/blur/brightness checks)
     4. **Student Portal & Timetable** (live percentage, target calculator, weekly schedule)
   - Concise feature badges: Timetable-linked sessions · 4 marking modes · Teaching logbook & marks · Audited overrides & student correction requests.

7. **Slide 7 — Innovation, Security & Responsible AI (Off-White `#F8FAFC`):**
   - Opening line: *"SAMS does not simply recognize faces — it embeds verification inside institutional rules."*
   - Left Panel (**Engineering Differentiators vs. Third-Party Models**): Clear separation between InsightFace pretrained backbone and SAMS contributions (timetable-driven session lifecycle, `UNIQUE(session_id, student_id)` lock, human-in-the-loop bucket confirmation, 4 fallback marking modes, responsive 5-role portal).
   - Right Panel (**Implemented Security & Biometric Governance vs. Future Scope**):
     - *Implemented:* `bcrypt` hashes + policy; revocable `auth_sessions` JWT (`8h` / `7d`); server-side 5-role RBAC + faculty class-scoping; **Fernet (AES-128-CBC + HMAC-SHA256)** encrypted embeddings (`face_profiles`) never exposed via API; consent gate (`biometric_consent_at`) & self-withdrawal; no enrollment photos stored; append-only `audit_logs`; production HSTS/CSP/rate-limits & CSV formula-injection defense.
     - *Explicitly Not Claimed:* Proven photo liveness/spoof immunity, hardware-backed HSM key storage, or formal regulatory certification.

8. **Slide 8 — Testing, Validation & Reproducible Evidence (White `#FFFFFF`):**
   - Headline: *"Verified end-to-end engineering — with honest measurement boundaries."*
   - Top KPI strip: **270** Backend Tests Pass · **62 × 7** Browser Audit (0 Overflow/Errors) · **66-Student** Cohort Probe Verified · **0** Known CVEs (`npm` + `pip-audit`).
   - Left visual: Clean bar chart of **SCRFD Tiled Detection Benchmark** (16 CPU threads: `640` tile = `2.8 s` on 12 MP / `5.5 s` on 24 MP vs `1280` tile = `11.9 s` / `26.1 s`, finding `42/42` faces `18–160 px`) + **Live Stream Synthetic Smoke Test** (`VERIFYING ×3 → VERIFIED ×5`, first PRESENT in `1.47 s`, unknown kept `UNKNOWN`).
   - Right table: **Cohort & Security Probe Evidence** (66 active records: duplicate mark = 1 row, close = 1 present + 65 absent = 66, restart persistence, student `403` isolation across staff/peer endpoints, SQL injection search safely neutralized).
   - Prominent Amber Disclosure Banner: *"Classroom recognition accuracy (FAR/FRR) on real student cohorts has not yet been benchmarked; similarity thresholds are currently configuration defaults."*

9. **Slide 9 — Impact, Live Demo Plan & Future Roadmap (Off-White `#F8FAFC`):**
   - Three structured columns:
     - **Impact & Feasibility:** Students (live transparency + target calculator), Faculty (seconds-level marking + easy review), Institutions (auditable single record + CSV/XLSX/PDF); runs on ordinary CPU hardware (`ONNX Runtime CPU`), online or fully offline via SQLite/PostgreSQL.
     - **Blind Live Demo Sequence (`localhost:5173`):** 1. Sign in → 2. Guided Face Check/Enroll → 3. Start Lecture Session → 4. Live/Photo Recognition → 5. Faculty Verification & Override → 6. Close Session, Audit Log & Export *(backup screenshots & manual fallback ready if camera fails)*.
     - **Current Limits & Roadmap:** Measure consented local cohort accuracy & calibrate thresholds; active blink/head-turn liveness; shared Redis/vector cache for multi-worker horizontal scaling; offline-first mobile capture sync; ERP/LMS webhooks.

10. **Slide 10 — Conclusion & Questions (Deep Navy `#0F172A` Finale):**
    - Headline: *"From manual attendance to intelligent academic management."*
    - Summary line: SAMS unites computer vision, academic timetables, and human accountability into a practical, privacy-aware platform.
    - Tagline: **"Less time recording attendance. More time educating."**
    - Large focal **"Questions?"** section + Blind Project Entry Badge (`[Competition Entry Code]`) + Offline Local Demo Note (`http://localhost:5173`) + 5-metric footer strip (`41 Tables · 176 Endpoints · 5 Roles · 270 Tests · CPU-Ready`).

---

## 6. What's Left to the Builder

1. Inspect installed Linux fonts via `fc-list` and choose a clean sans-serif installed locally (e.g., `Inter` or `Liberation Sans` / `DejaVu Sans`) so `.pptx` and LibreOffice `.pdf` exports have zero wrapping or clipping mismatch.
2. Spin up a temporary disposable SAMS backend + built frontend on an unused port (using a temp SQLite directory, fictional `CSE-4A` data, `tests/fixtures/synthetic_faces_*.jpg`, and zero real student data) to capture crisp light-mode and dark-mode screenshots (`Admin Dashboard`, `Photo Attendance Review`, `Face Enrollment`, `Student Overview & Attendance`, `Reports`). Shut down cleanly when done.
3. Build high-DPI HTML/SVG → PNG visuals (`ecosystem`, `workflow`, `architecture`, `ai_pipeline`, `scrfd_chart`, `hero_mockup`) via headless Chrome, then assemble the 10-slide editable `.pptx` via `python-pptx` (including complete speaker notes per slide).
4. Export `.pdf` via `libreoffice --headless --convert-to pdf`, convert all 10 PDF pages to PNG via `pdftoppm -png -r 150`, and visually inspect every single slide for overlap, clipping, contrast, alignment, and strict blind-mode compliance.
5. Write `SPEAKER_NOTES.md`, `SCRIPT_5MIN.md`, `JUDGE_QA.md` (35+ Q&As + References + DB/API summary + Evidence index), `LIVE_DEMO_CHECKLIST.md`, and `BACKUP_DEMO_PLAN.md` in `outputs/presentation/`.
