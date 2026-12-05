# SAMS polish verification

## Build and tests

Phase 6 adds component tests for sign-in retry, the period calendar, and opening and downloading Word attachments. The backend tests cover account state, attendance session paging and presence, class and project attachments, and recognition responses with synthetic input. The broader backend run uses an in-memory test database, a temporary directory for the legacy app, and a generated in-memory encryption key.

The synthetic backend suite passed with **241 tests** and **20 face-photo cases deselected**. All **3 frontend component tests** passed, as did the TypeScript and Vite production build. The same backend test selection before and after adding regressions produced the following combined line and branch coverage.

| Backend area | Before | After |
| --- | ---: | ---: |
| Authentication API | 55.3% | 58.7% |
| Attendance API | 59.0% | 62.6% |
| WhatsCat group API | 26.7% | 41.4% |
| Recognition API | 28.1% | 40.2% |
| Backend total | 66.4% | 67.0% |

The Playwright layout check ran at 360, 390, 768, 1024, 1366, and 1920 px. All 399 checks passed across five roles and the public account pages, with zero reported browser errors. The populated checks include a roster of 121 students, long names and filenames, a right-to-left timetable and chat, simulated phone safe areas, and a slowed connection. The commands are in [README](../README.md#verification-commands).

## Migration rehearsal

The round trip passed on SQLite and PostgreSQL 16.2. The test bootstrapped a disposable database, downgraded to `20261201_academic`, inserted a synthetic subject, then upgraded through `20261205_chat_groups`, `20261205_group_files` and `20261205_backend_indexes`. It verified the group attachment tables and attendance index, rolled back, and upgraded again. The subject survived and Alembic reported no new upgrade operations at head.

The pre-existing, from-base Alembic chain failed separately at `39ffa3306d5f`. SQLite rejected the foreign-key alteration and PostgreSQL reported that `timetable_entries` did not yet exist. Fresh installations use `scripts.bootstrap_database`. The rehearsal covers the recent migration chain on synthetic data.

## Performance

Baseline `8be6fa5` compared with the Phase 6 build. The local HTTP measurements used a single server worker and disposable SQLite data with 25 classes, 20 subjects, 200 students, 50 sessions and 10,000 attendance records. Each median and 95th percentile uses 20 requests after four warmups. Times are milliseconds.

| Request | Before median | After median | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| List 50 attendance sessions | 173.28 | 26.21 | 315.06 | 32.92 |
| Dashboard summary | 37.54 | 20.36 | 44.69 | 25.55 |
| Attendance analytics | 28.53 | 28.55 | 59.37 | 41.42 |
| Subjects | 18.96 | 7.36 | 33.36 | 9.10 |
| Class timetable | 17.62 | 7.40 | 45.96 | 9.92 |
| List 50 students | 8.10 | 9.16 | 11.64 | 12.12 |
| Classes | 6.38 | 5.88 | 8.14 | 7.66 |

Gzipped JavaScript referenced by the initial HTML fell from 91,670 to 83,163 bytes, including its module preloads. Three Lighthouse 12.8.2 mobile runs per build on the sign-in page produced median performance scores of 84 before and 91 after. Median Largest Contentful Paint fell from 3.65 s to 2.83 s. These measurements describe local builds and synthetic traffic.

## Remaining verification

Physical camera accuracy, Safari layout, actual phone cutouts, and production performance require separate checks.
