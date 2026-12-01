# Atendel academic expansion, 1 December 2026

The academic preview runs locally on port 8019 from branch `joyson`, with uncommitted changes on top of commit `71a2f23`. It uses a private copy of the earlier roster preview. The source and copy each contained 67 login accounts, 66 student records and 14 face templates at verification. All 14 copied templates were encrypted. Screenshots and workflow tests use separate synthetic accounts.

## Implementation and files

| Area | Delivered | Main files |
|---|---|---|
| Student and staff dashboards | Personal timetable, attendance totals by subject, recent results, events, class announcements and face status. Faculty get daily totals, pending tasks and the seven-day logbook. Administrators can maintain teacher profiles and class assignments. | `backend/app/api/v1/academic_workspace.py`, `frontend/src/features/academics/AcademicWorkspace.tsx`, `frontend/src/App.tsx`, `frontend/src/layouts/navigation.ts` |
| Student profiles | Scoped personal fields, private profile pictures, administrator academic fields, validation and audit. Separate enrollment and recognition dialogs. | `backend/app/api/v1/student_profile.py`, `backend/app/models/student_profile.py`, `frontend/src/features/users/StudentProfileCard.tsx`, `frontend/src/features/users/StudentRequests.tsx` |
| Biometrics | Consent gate, voluntary auto-capture, manual alternative, template encryption, scoped recognition test, withdrawal and legacy migration tool. | `backend/app/core/biometrics.py`, `backend/app/services/enrollment_service.py`, `backend/app/services/recognition_service.py`, `scripts/encrypt_biometric_templates.py` |
| Events | Administrator creation, audience targeting, publication and cancellation. Students and faculty have list/calendar views and event updates. | `backend/app/api/v1/academic_events.py`, `frontend/src/features/academics/EventsPage.tsx`, `frontend/src/components/StudentNotifications.tsx` |
| Marks | Class-scoped teacher entry, bulk editing, draft/submission/publication, audit history and version checks. Published student results include weighted percentages, subject summaries, progress and a downloadable CSV report card. | `backend/app/api/v1/assessments.py`, `backend/app/models/academic_records.py`, `frontend/src/features/academics/MarksPage.tsx` |
| Teaching | Weekly slot owners, substitute and cancellation exceptions, holiday handling, conflict checks, scoped rosters, attendance-session links, draft and submitted logs, corrections and administrator review. | `backend/app/api/v1/teaching.py`, `backend/app/services/teaching_conflicts.py`, `backend/app/services/class_service.py`, `backend/app/models/teaching.py`, `frontend/src/features/teaching/TeachingWorkspace.tsx` |

## Data and rollout

Alembic revision `20261201_academic` follows `20261126_chat_files` and creates eight tables. It reuses existing classes, subjects, users, timetables, sessions and audit logs. SQLite and PostgreSQL disposable migration runs each started with the previous revision and a populated user record. Both preserved that record, added all eight tables and passed Alembic schema-drift checks.

Existing weekly slots need administrator teacher assignment. The institution time zone defaults to Asia/Kolkata. Student dashboard percentages use recorded attendance. Marks calculations include scored assessments and absences, exclude exemptions, and use the configured assessment weights. The default weight follows the assessment maximum.

Production rollout is pending. Rehearse the upgrade against a backup, provision and securely back up a dedicated Fernet `BIOMETRIC_KEY`, and perform the documented legacy-template backfill during maintenance. A database downgrade drops the new module tables. Restoring academic work entered since rollout requires a data backup.

## QA

- Full regression run passed 240 tests. Focused role tests also exercised profile access, marks draft privacy, publication and correction history, timetable conflicts, cancellations, logbook review and student overview.
- Chrome covered 60 role/page combinations at seven widths from 320 to 1920 pixels. The sweep recorded zero horizontal overflow, browser errors and failed HTTP responses. This sweep did not run an automated accessibility ruleset.
- A teacher submitted a bulk score, the student could not see the draft, the administrator published it, and the student saw 75% and downloaded the CSV. Another workflow assigned a real timetable slot, exercised logbook return and approval, refreshed the page and opened the matching attendance session.
- A file-backed browser camera and the actual recognition engine verified the front-pose flow, matching, browser permission denial and retry, camera release, student profile update and consent withdrawal. Physical-device seven-pose accuracy, lighting diversity and spoof resistance remain unverified.
- TypeScript and Vite production build passed. Ruff fatal-error checks and focused TypeScript ESLint checks passed. Remote CI and deployment were outside this local verification.

## Student privacy

India was treated as the institution's jurisdiction for this review. The November 2025 commencement notification schedules relevant processing and child-data provisions 18 months after publication. The final Rules also phase in verifiable parental consent. The app gates self-consent on an administrator-maintained birth date. A minor or student of unknown age needs a staff member to attest that guardian authorization was verified. The institution owns identity verification, age evidence, retention, withdrawal handling and authorization records. Operational and legal sign-off remains outstanding. [Commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf) · [Digital Personal Data Protection Rules](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf)

## Local evidence

- [Responsive route measurements and browser errors](/home/joyson/Documents/Atend-academic-review/workspace-audit.json)
- [Student mobile profile](screenshots/student-profile-mobile.png)
- [Marks results on mobile](/home/joyson/Documents/Atend-UI-review/academic-expansion/student-marks-320.png)
- [Events on mobile](/home/joyson/Documents/Atend-UI-review/academic-expansion/student-events-320.png)
- [Teacher dashboard](/home/joyson/Documents/Atend-audit-2026-12-01/teaching/dashboard-1440.png)
- [Approved teaching logbook](/home/joyson/Documents/Atend-audit-2026-12-01/teaching/approved-logbook.png)
