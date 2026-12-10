# API reference

The backend is a FastAPI application. The canonical prefix is **`/api/v1`**; `/api` is a compatibility alias for the same routes. In development the interactive documentation is at `http://localhost:8000/api/v1/docs`. In production it is off unless `ENABLE_API_DOCS=true` is set.

## Conventions

| Topic | Behaviour |
| --- | --- |
| Authentication | `Authorization: Bearer <access_token>`. Get tokens from `POST /auth/login` with `{"username_or_email", "password"}`. Renew them with `POST /auth/refresh`, and revoke them with `POST /auth/logout`. |
| Public routes | `/health`, `/api/v1/health`, `/api/v1/ping`, `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/setup-status`, `/auth/bootstrap-admin` (only while no admin exists). |
| Roles | `ADMIN`, `HOD`, `FACULTY`, `OPERATOR`, `STUDENT`. Students get `403` on staff routes, and faculty get `403` outside their assigned classes. |
| Errors | `{"success": false, "detail": "...", "error": {"code", "message", "details"}}`. Validation failures return `422` with per-field `details`. |
| Pagination | List routes take `page` and `limit` (`limit` ≤ 100) and return `items`, `total`, `page`, `limit` and `total_pages`. |
| Rate limits (production) | Login and registration, live recognition, photo and video uploads, and chat files are limited per IP. Throttled requests get `429` with a `Retry-After` header. |
| Uploads | `multipart/form-data`, field `file`. The size limit depends on the route: student face photos 2 MB, recognition frames 10 MB, anonymous detection 15 MB, classroom photos 20 MB, videos 500 MB, chat files 10 MB. |

## Main workflows

```text
POST /auth/login                                        → access_token, refresh_token, user
POST /attendance/sessions                               → create a session (class, subject, room, date, times)
PUT  /attendance/sessions/{id}/start                    → status ACTIVE
POST /attendance/manual?session_id&student_id&status    → manual mark (PRESENT, ABSENT, LATE, EXCUSED)
POST /recognition/process                               → live camera frame → temporal verification → mark
POST /media-attendance/image/preview  + /image/confirm  → classroom photo → staff review → mark
POST /media-attendance/video                            → recorded lecture → capture-time check → background job → mark
POST /media-attendance/jobs/{job_id}/override           → use a video that failed the capture-time check (reason, audited)
PUT  /attendance/records/{record_id}/override           → audited correction
PUT  /attendance/sessions/{id}/close                    → unrecorded roster students become ABSENT
GET  /reports/export/{csv|xlsx|pdf}                     → reports
GET  /auth/my-attendance                                → student's own records
```

## Endpoint inventory

Generated from the running application's OpenAPI document. Read the role requirements in the route code (`backend/app/api/v1/`), because OpenAPI does not show them.

<!-- Generated from /api/v1/openapi.json: 176 operations under /api/v1 -->

<details>
<summary><strong>Academic Subjects</strong> (5)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/subjects` | Create Subject |
| GET | `/subjects` | List Subjects |
| GET | `/subjects/{subject_id}` | Get Subject Details |
| PUT | `/subjects/{subject_id}` | Update Subject |
| DELETE | `/subjects/{subject_id}` | Delete / Deactivate Subject |

</details>

<details>
<summary><strong>Academic events</strong> (3)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/academic-events` | Events |
| POST | `/academic-events` | Create Event |
| PUT | `/academic-events/{event_id}` | Edit Event |

</details>

<details>
<summary><strong>Academic workspace</strong> (5)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/academic-workspace/institution` | Institution |
| GET | `/academic-workspace/my-classes` | My Classes |
| GET | `/academic-workspace/overview` | Overview |
| GET | `/academic-workspace/teachers` | Teachers |
| PUT | `/academic-workspace/teachers/{teacher_id}` | Edit Teacher |

</details>

<details>
<summary><strong>Anonymous detection</strong> (1)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/detection/photo` | Detect Photo |

</details>

<details>
<summary><strong>Assessments</strong> (8)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/assessments` | Assessments |
| POST | `/assessments` | Create |
| GET | `/assessments/mine` | Mine |
| GET | `/assessments/options` | Options |
| GET | `/assessments/summary` | Summary |
| GET | `/assessments/{aid}` | Detail |
| PUT | `/assessments/{aid}` | Save |
| GET | `/assessments/{aid}/history` | History |

</details>

<details>
<summary><strong>Attendance Management</strong> (15)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/attendance/manual` | Record Manual Attendance or Excused Absence |
| POST | `/attendance/recognize-frame` | Recognize Faces and Mark Attendance from Camera Frame |
| POST | `/attendance/recognize-image` | Recognize Faces and Mark Attendance from Captured/Uploaded Photo |
| PUT | `/attendance/records/{record_id}/override` | Manual Attendance Override |
| POST | `/attendance/sessions` | Create Attendance Session |
| GET | `/attendance/sessions` | List Attendance Sessions |
| GET | `/attendance/sessions/{session_id}` | Get Session Details |
| POST | `/attendance/sessions/{session_id}/batch-mark` | Batch Mark Attendance |
| PUT | `/attendance/sessions/{session_id}/close` | Close Session & Mark Absentees |
| POST | `/attendance/sessions/{session_id}/mark` | Mark Student Attendance |
| GET | `/attendance/sessions/{session_id}/presence` | Get Live Presence Status for Session |
| GET | `/attendance/sessions/{session_id}/records` | Get Session Attendance Records |
| GET | `/attendance/sessions/{session_id}/roster` | Get Complete Live Class Roster for Session |
| PUT | `/attendance/sessions/{session_id}/start` | Start Session |
| GET | `/attendance/students/{student_id}` | Get Student Attendance History |

</details>

<details>
<summary><strong>Authentication & Access Control</strong> (12)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/auth/bootstrap-admin` | Bootstrap Admin |
| POST | `/auth/login` | Login and receive access/refresh tokens |
| POST | `/auth/logout` | Revoke the current session |
| GET | `/auth/me` | Get current authenticated user profile |
| GET | `/auth/my-attendance` | My Attendance |
| POST | `/auth/refresh` | Rotate a refresh token |
| POST | `/auth/register` | Register a student or administrator-created account |
| GET | `/auth/setup-status` | Setup Status |
| GET | `/auth/users` | List Users |
| POST | `/auth/users` | Create User |
| PATCH | `/auth/users/{user_id}` | Update User |
| PUT | `/auth/users/{user_id}/student` | Link Student |

</details>

<details>
<summary><strong>Classes & Sections</strong> (16)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/classes` | Create Class Section |
| GET | `/classes` | List Classes |
| GET | `/classes/timetable/current` | Get Current Active Timetable Entry |
| GET | `/classes/timetable/entries` | List All Timetable Entries |
| PUT | `/classes/timetable/entries/{entry_id}` | Update Timetable Slot / Map Subject |
| DELETE | `/classes/timetable/entries/{entry_id}` | Delete Timetable Slot |
| GET | `/classes/{class_id}` | Get Class Details |
| PUT | `/classes/{class_id}` | Update Class |
| DELETE | `/classes/{class_id}` | Delete Class |
| GET | `/classes/{class_id}/batches` | List Batches |
| POST | `/classes/{class_id}/batches` | Create Batch |
| PUT | `/classes/{class_id}/batches/{batch_id}` | Update Batch |
| DELETE | `/classes/{class_id}/batches/{batch_id}` | Delete Batch |
| GET | `/classes/{class_id}/subjects` | Class Subjects |
| GET | `/classes/{class_id}/timetable` | Get Class Timetable |
| POST | `/classes/{class_id}/timetable` | Add Timetable Slot |

</details>

<details>
<summary><strong>Classroom</strong> (10)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/classroom` | Board |
| POST | `/classroom` | Publish |
| POST | `/classroom/notes` | Share Note |
| POST | `/classroom/{class_id}/attachments` | Upload Group Attachment |
| GET | `/classroom/{class_id}/attachments/{message_id}` | Download Group Attachment |
| GET | `/classroom/{class_id}/attachments/{message_id}/office` | Preview Group Attachment |
| GET | `/classroom/{class_id}/messages` | Group Messages |
| POST | `/classroom/{class_id}/messages` | Send Group Message |
| PUT | `/classroom/{post_id}/submission` | Turn In |
| GET | `/classroom/{post_id}/submissions` | Review Submissions |

</details>

<details>
<summary><strong>Compliance & Audit Logs</strong> (2)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/audit-logs` | List Audit Logs |
| GET | `/audit-logs/{event_id}/message` | Read Audited Message |

</details>

<details>
<summary><strong>Dashboard</strong> (1)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/dashboard/summary` | Consolidated Dashboard Summary |

</details>

<details>
<summary><strong>Department</strong> (1)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/department/overview` | Overview |

</details>

<details>
<summary><strong>Face Recognition</strong> (12)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/recognition/analyze-frame` | Analyze Frame |
| GET | `/recognition/config` | Get Full AI Recognition Configuration |
| PUT | `/recognition/config` | Update AI Recognition Configuration |
| POST | `/recognition/config` | Update AI Recognition Configuration (POST) |
| POST | `/recognition/debug/detect` | Debug Face Detection Endpoint |
| POST | `/recognition/detect` | Detect Faces and Analyze Quality in Frame |
| POST | `/recognition/process` | Process Image Frame for Face Recognition |
| POST | `/recognition/stream/reset` | Reset Stream Tracking & Identity Cache |
| POST | `/recognition/sync-gallery` | Synchronize In-Memory Vector Gallery with Database |
| GET | `/recognition/thresholds` | Get Active Similarity Thresholds |
| PUT | `/recognition/thresholds` | Update Similarity Thresholds |
| POST | `/recognition/thresholds` | Update Similarity Thresholds (POST) |

</details>

<details>
<summary><strong>Health & System</strong> (2)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/health` | System and Database Health Check |
| GET | `/ping` | Quick Liveness Probe |

</details>

<details>
<summary><strong>Media Attendance</strong> (11)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/media-attendance/analyze-image` | Diagnostic Face Detection & Recognition on Image |
| POST | `/media-attendance/image` | Analyze Static Image for Attendance |
| POST | `/media-attendance/image-attendance` | Analyze Static Image for Attendance (Alias) |
| GET | `/media-attendance/jobs` | List Media Processing Jobs |
| GET | `/media-attendance/jobs/{job_id}` | Get Media Job Status & Summary |
| DELETE | `/media-attendance/jobs/{job_id}` | Delete Media Job and Storage File |
| POST | `/media-attendance/jobs/{job_id}/cancel` | Cancel Running Video Processing Job |
| POST | `/media-attendance/jobs/{job_id}/override` | Use a video that failed the capture-time check (`override_reason`, 10+ characters) |
| GET | `/media-attendance/jobs/{job_id}/results` | Get Detailed Processing Results for Media Job |
| GET | `/media-attendance/session-validation/{session_id}` | Validate Session & Enrolled Student Biometrics |
| POST | `/media-attendance/video` | Upload Video for Attendance Processing |
| POST | `/media-attendance/video-attendance` | Upload Video for Attendance Processing (Alias) |

</details>

<details>
<summary><strong>Offline Edge Synchronization</strong> (4)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/sync/pull` | Pull Incremental Delta Updates |
| POST | `/sync/push` | Push Batch Events from Edge |
| GET | `/sync/status` | Get Sync Queue Status |
| POST | `/sync/trigger` | Trigger Sync Flush |

</details>

<details>
<summary><strong>Photo Attendance</strong> (3)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/media-attendance/image/batches` | Batches |
| POST | `/media-attendance/image/confirm` | Confirm |
| POST | `/media-attendance/image/preview` | Preview |

</details>

<details>
<summary><strong>Reporting & Analytics</strong> (3)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/reports/analytics` | Get Institutional Attendance Analytics |
| GET | `/reports/export/{file_format}` | Export attendance records |
| GET | `/reports/summary` | Get Institutional Attendance Analytics Summary Alias |

</details>

<details>
<summary><strong>Semester Results</strong> (4)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/semester-results/mine` | Own Results |
| GET | `/semester-results/students` | Roster |
| GET | `/semester-results/students/{student_id}` | Staff Sheet |
| PUT | `/semester-results/students/{student_id}` | Publish |

</details>

<details>
<summary><strong>Student Management</strong> (11)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/students` | List Students with Search and Filters |
| POST | `/students` | Register a New Student |
| POST | `/students/import-roster` | Import Roster |
| GET | `/students/stats` | Student Metrics Summary |
| GET | `/students/{student_id}` | Get Student Details |
| PUT | `/students/{student_id}` | Update Student Profile |
| DELETE | `/students/{student_id}` | Delete Student |
| POST | `/students/{student_id}/enroll` | Capture & Enroll Face Sample |
| DELETE | `/students/{student_id}/enroll` | Remove a student's face data |
| POST | `/students/{student_id}/enroll/check` | Check Enrollment |
| GET | `/students/{student_id}/enroll/status` | Get Enrollment Status |

</details>

<details>
<summary><strong>Student Portal</strong> (17)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/student-portal/classmates` | Classmates |
| GET | `/student-portal/classmates/inbox` | Inbox |
| POST | `/student-portal/classmates/{peer_id}/attachments` | Send Attachment |
| GET | `/student-portal/classmates/{peer_id}/attachments/{message_id}` | Download Attachment |
| GET | `/student-portal/classmates/{peer_id}/attachments/{message_id}/office` | Inspect Office |
| POST | `/student-portal/classmates/{peer_id}/attachments/{message_id}/office` | Share Office Edit |
| GET | `/student-portal/classmates/{peer_id}/messages` | Messages |
| POST | `/student-portal/classmates/{peer_id}/messages` | Send Message |
| POST | `/student-portal/corrections` | Submit Correction |
| POST | `/student-portal/face` | Submit Face |
| POST | `/student-portal/face/check` | Check Face Pose |
| POST | `/student-portal/face/match` | Test Face Match |
| POST | `/student-portal/face/update-request` | Request Face Update |
| GET | `/student-portal/requests` | Student Requests |
| GET | `/student-portal/review` | Review Queue |
| POST | `/student-portal/review/{request_id}` | Review Request |
| GET | `/student-portal/timetable` | Student Timetable |

</details>

<details>
<summary><strong>Student profiles</strong> (8)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/student-profiles/me` | Own |
| PATCH | `/student-profiles/me` | Update Own |
| DELETE | `/student-profiles/me/biometric` | Withdraw |
| GET | `/student-profiles/{sid}` | Administrative |
| PATCH | `/student-profiles/{sid}` | Update Administrative |
| POST | `/student-profiles/{sid}/consent` | Consent |
| GET | `/student-profiles/{sid}/picture` | Picture |
| PUT | `/student-profiles/{sid}/picture` | Upload Picture |

</details>

<details>
<summary><strong>Teacher Assignments</strong> (2)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/teacher-assignments/{teacher_id}` | Get Assignments |
| PUT | `/teacher-assignments/{teacher_id}` | Save Assignments |

</details>

<details>
<summary><strong>Teaching</strong> (9)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/teaching/dashboard` | Dashboard |
| PUT | `/teaching/exception/{slot_id}/{day}` | Change |
| GET | `/teaching/logbook` | Logbook |
| PUT | `/teaching/logbook/{slot_id}/{day}` | Save |
| GET | `/teaching/management` | Management |
| PUT | `/teaching/owner/{slot_id}` | Assign |
| POST | `/teaching/review/{entry_id}` | Review |
| GET | `/teaching/roster/{slot_id}` | Roster |
| GET | `/teaching/schedule` | Schedule |

</details>

<details>
<summary><strong>WhatsCat</strong> (11)</summary>

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/whatscat/groups` | Groups |
| POST | `/whatscat/groups` | Create |
| POST | `/whatscat/groups/join/{code}` | Join |
| GET | `/whatscat/groups/roster/{class_id}` | Candidates |
| POST | `/whatscat/groups/{gid}/attachments` | Upload Group Attachment |
| GET | `/whatscat/groups/{gid}/attachments/{message_id}` | Download Group Attachment |
| GET | `/whatscat/groups/{gid}/attachments/{message_id}/office` | Preview Group Attachment |
| POST | `/whatscat/groups/{gid}/manage` | Manage |
| GET | `/whatscat/groups/{gid}/members` | Members |
| GET | `/whatscat/groups/{gid}/messages` | History |
| POST | `/whatscat/groups/{gid}/messages` | Send |

</details>

## Capture-time verification (added 10 December 2026)

Photos and videos used for attendance are checked against the selected session's scheduled time
(institution timezone, `MEDIA_TIME_TOLERANCE_MINUTES` either side). Statuses: `VERIFIED`, `TIME_MISMATCH`,
`DATE_MISMATCH`, `METADATA_UNAVAILABLE`, `TIMEZONE_UNCERTAIN`, `METADATA_INCONSISTENT`, `LIVE_CAPTURE`.

- **`POST /media-attendance/image/preview`** accepts, per photo, `images` (the possibly resized photo),
  optional `headers` (the first 256 KB of the original file, which keeps the EXIF that resizing drops) and
  optional `capture_methods` (`UPLOAD`, `CAMERA`, `WEBCAM`). Each image in the response has a `media` object:
  `verification`, `reuse` (earlier use of the same or a very similar file), `metadata` (never GPS coordinates),
  `needs_override` and a signed `media_ref`.
- **`POST /media-attendance/image/confirm`** requires `media: [{media_ref, override_reason}]` for every photo
  used. A photo with `needs_override` needs a reason of at least 10 characters, or the call returns
  **409** `{"code": "MEDIA_VERIFICATION_REQUIRED", ...}`. Roles outside `MEDIA_OVERRIDE_ROLES` get 403.
- **`POST /media-attendance/video`** takes an optional `override_reason`. A video that needs one and has none
  is stored as job status **`AWAITING_VERIFICATION`**: nothing is processed or marked until
  `POST /media-attendance/jobs/{id}/override` or `DELETE /media-attendance/jobs/{id}`. The same video uploaded
  twice to one session returns 409. Job responses include `verification`.
- The older auto-marking endpoints (`/media-attendance/image`, `/attendance/recognize-image`) only mark photos
  whose check needs no decision; otherwise they return the analysis with `message` and mark nothing.

Every override writes an `audit_logs` row (`MEDIA_OVERRIDE`) with the reason, the teacher, the session window,
the file's metadata, any reuse and the server time.

**Teacher IDs.** FACULTY and HOD accounts get `staff_code` (TCH0001, …). `POST /auth/login` accepts it
(case-insensitive) in `username_or_email`. `POST /auth/users` and `PATCH /auth/users/{id}` accept `phone`,
`designation` and `joined_on`; user responses include those and `last_login_at`.
