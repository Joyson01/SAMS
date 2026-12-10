# Architecture

SAMS is a single FastAPI backend serving a React single-page app, with face processing in the same Python process.

```mermaid
flowchart LR
    subgraph Browser
        UI[React 18 + TypeScript SPA<br/>Vite build, Tailwind]
        Cam[Browser camera<br/>getUserMedia]
    end
    subgraph Server["Backend process (one worker)"]
        API[FastAPI routers<br/>backend/app/api/v1]
        SVC[Services<br/>attendance, academics, portal, reports]
        REC[Recognition service<br/>in-memory gallery, trackers]
        AI[ai_engine<br/>SCRFD · alignment · ArcFace · ByteTrack]
        RT[ONNX Runtime CPU]
    end
    DB[(SQLite dev /<br/>PostgreSQL prod)]
    Cam --> UI
    UI -- "REST + Bearer JWT" --> API
    UI -- "WebSocket (WhatsCat, live)" --> API
    API --> SVC --> DB
    API --> REC --> AI --> RT
    REC -- "load encrypted templates" --> DB
```

## Layers

| Layer | Responsibility | Source |
| --- | --- | --- |
| Interface | Role-based navigation, pages, forms, camera capture, overlays, themes | `frontend/src/` (`App.tsx`, `layouts/navigation.ts`, `features/`, `components/`) |
| API | Validation (Pydantic), authentication, role and class-scope checks, consistent error envelope | `backend/app/api/v1/`, `backend/app/core/security.py`, `core/teacher_access.py` |
| Services | Session lifecycle, marking rules, reports, portal requests, timetable, marks | `backend/app/services/` |
| Persistence | SQLAlchemy async models, sessions, Alembic migrations | `backend/app/models/`, `backend/app/database/`, `backend/alembic/` |
| Vision | Detection, alignment, quality, pose, embeddings, matching, tracking, temporal verification | `ai_engine/` |

## Runtime state

The database holds all persistent state. The backend process also keeps:

- the **face gallery**: decrypted templates loaded at startup and refreshed after enrollment changes;
- **live-stream trackers** and the observation windows used for temporal verification;
- **rate-limit buckets** and **WhatsCat** socket subscriptions.

That's why production must run **one backend worker**. A restart clears this state but not the database.

## Attendance paths

| Path | Trigger | Writes attendance when | Code |
| --- | --- | --- | --- |
| Manual | Staff selects a status | Immediately, and it is audited | `attendance_service.mark_manual_attendance` |
| Live camera | Browser frames sent to `/recognition/process` | A track is verified across several frames (default window 7, at least 4 frames, 75 % consistency) above the recognition threshold | `recognition_service.py`, `ai_engine/verification/temporal_verifier.py` |
| Classroom photo | `/media-attendance/image/preview` then `/confirm` | Staff confirm the proposed matches. Uncertain faces need explicit review. | `photo_attendance_service.py` |
| Recorded video | `/media-attendance/video` (background job) | A student is seen in at least 2 sampled frames or above the high-confidence score, and is on the session roster | `media_attendance_service.process_video_background` |
| Session close | `PUT /attendance/sessions/{id}/close` | Roster students without a record become `ABSENT` | `attendance_service.close_session` |

Every path writes through the same `attendance_records` table and its `UNIQUE (session_id, student_id)` constraint. A second mark updates the existing row: an absent student can be recovered to present, but a present mark is never duplicated.

## Face recognition pipeline

```mermaid
flowchart LR
    F[Frame or photo] --> D[SCRFD detection<br/>boxes + 5 landmarks]
    D --> Q[Quality & pose checks<br/>size, blur, brightness, yaw/pitch/roll]
    Q --> A[Similarity-transform alignment<br/>112×112 crop]
    A --> E[ArcFace ResNet-50<br/>512-d embedding, L2-normalised]
    E --> M[Cosine similarity vs gallery<br/>open-set decision + margin]
    M --> T{Path}
    T -->|live| V[Track + temporal verification]
    T -->|photo| R[Verified / needs review / unknown buckets]
    T -->|video| W[Per-student frame votes]
```

The models come from InsightFace's pretrained `buffalo_l` package. SAMS doesn't train them: enrollment only stores reference embeddings.

## Configuration

Settings are environment variables read by `backend/app/core/config.py` (pydantic-settings). See `.env.example` for the full list, and [deployment.md](deployment.md) for production values.
