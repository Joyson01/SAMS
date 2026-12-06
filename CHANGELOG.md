# Changelog

## Unreleased

## 1.1.0

- **WhatsCat.** Students can share files in groups they can post to. Staff create custom groups. Text, images, PDFs and supported Office documents have in-app previews, and the original file can be downloaded.
- **Attendance and timetable.** The student timetable has day and week views. Attendance uses clearer status labels and a date-driven week grid. Staff rosters and chat histories render long lists in smaller windows.
- **Workspace.** Light and dark themes have consistent surfaces and focus states. Long names wrap or expose their full text where space is limited. Mobile controls and the chat composer respect phone safe areas.
- **Performance and operations.** Route code loads on demand. The backend batches academic reads, aggregates attendance in SQL, reuses recognition models, reports database readiness, and logs request timings.
- **Testing.** Added fictional face fixtures for the full recognition suite and smoke scripts. The six-width Playwright audit uses synthetic campus data.
- **Migrations.** Alembic replays the complete schema on empty SQLite and PostgreSQL databases.
- **Production.** Added a Python lock, environment-only settings, HTTPS transport headers, and removed account and student identifiers from routine service logs.

See [verification and migration commands](README.md#verification-commands).
