# Contributing to SAMS

Thanks for helping. SAMS handles student records and face data, so privacy rules come first.

## Ground rules

- Never commit `.env`, databases (`data/`, `*.db`), key files (`*.key`, `*.pem`), logs, `outputs/`, student data or face images. `.gitignore` covers these; check `git status` before every commit anyway.
- Use only synthetic or consented test data. The tests and `scripts.smoke_test` create disposable databases with fictional people; never point them at a real database.
- Report security problems privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Set up

Follow **Getting started** in the [README](README.md). In short: Python 3.11 with `requirements.lock`, Node 20 in `frontend/`, and the InsightFace `buffalo_l` models (`python -m scripts.check_models`).

## Make a change

1. Create a branch from `main`.
2. Keep the change focused. Add or update tests next to the code you change (`tests/` for the backend, `*.test.ts` beside frontend code).
3. Run the same checks as CI:

   ```bash
   python -m pytest -q
   python -m scripts.check_migration_roundtrip
   npm --prefix frontend test
   npm --prefix frontend run build
   ```

4. For UI changes, also run the browser checks (need Playwright and Chrome):

   ```bash
   CHROME_CHANNEL=chrome python -m scripts.browser_workspace_audit /tmp/sams-audit   # every page at 320–1920 px
   python -m scripts.browser_upload_e2e /tmp/sams-upload                              # chat upload flow
   ```

5. Database schema changes need an Alembic migration. `check_migration_roundtrip` must pass on SQLite and PostgreSQL.
6. Open a pull request that says what changed, why, and how you tested it. Say plainly if you tested only in browser emulation and not on a physical phone or webcam.

## Style

- Python: type hints, small functions, `ruff` clean.
- TypeScript: strict mode, no `any` without a reason, Tailwind classes for styling.
- Keep error messages specific and actionable for the person who sees them.
- Do not claim accuracy figures that a test run has not measured.
