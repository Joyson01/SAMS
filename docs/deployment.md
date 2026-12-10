# Deployment

## Local (development and offline demo)

```bash
./start.sh            # Linux/macOS (start.bat on Windows)
./start.sh --check    # start, verify HTTP readiness, stop
```

`start.sh` runs `scripts/devserver.py`, which:

1. creates `.venv-attedel` and installs the backend and frontend dependencies;
2. creates `.env` from `.env.example` (with a random `SECRET_KEY`) if one doesn't exist;
3. starts Uvicorn on `127.0.0.1:8000` and Vite on `127.0.0.1:5173`, which proxies `/api` and `/outputs` to the backend.

Open http://localhost:5173. Ctrl+C stops both. A busy port gives an error rather than stopping another process. The app runs fully offline once the InsightFace `buffalo_l` model is in `~/.insightface/models/buffalo_l`; check with `python -m scripts.check_models`.

To serve the built SPA from the backend on one port, run `./scripts/start-prod.sh` (`scripts/start.sh --prod`; add `-b` to rebuild the frontend first).

## Production

The live deployment is **https://sams.joyson01.me/**, behind Cloudflare. On 8 December 2026 it reported `environment: production`, `db_type: postgresql` and a Let's Encrypt certificate valid until 20 February 2027.

### Required environment

| Variable | Value |
| --- | --- |
| `ENVIRONMENT` | `production` |
| `DATABASE_URL` | `postgresql+asyncpg://USER:PASSWORD@HOST:5432/DB` |
| `DATABASE_SYNC_URL` | `postgresql://…`, used by backup tooling |
| `DATABASE_FALLBACK_SQLITE` | `false` |
| `SECRET_KEY` | 48+ random characters, unique per deployment |
| `BIOMETRIC_KEY` | Fernet key. Back it up with the database. |
| `BOOTSTRAP_TOKEN` | Random value, needed only to create the first administrator |
| `BACKEND_CORS_ORIGINS` | `[]` for same-origin hosting |
| `TRUSTED_CLOUDFLARE_PROXY_IPS` | Exact peer IPs of a private Cloudflare tunnel, or blank |
| `ENABLE_API_DOCS` | Leave unset (docs off) |

The app refuses to start in production with the development `SECRET_KEY`, without an explicit `DATABASE_URL`, or with the default admin password.

### Option A: Docker Compose (PostgreSQL + backend + Nginx)

```bash
export POSTGRES_PASSWORD=... SECRET_KEY=... BIOMETRIC_KEY=... BOOTSTRAP_TOKEN=...
docker compose up -d --build
docker compose exec backend python -m alembic -c backend/alembic.ini upgrade head
curl -k https://localhost/health
```

`infra/nginx/nginx.conf` redirects HTTP to HTTPS, sets HSTS and CSP, and proxies `/api`, `/ws` and `/outputs` to the backend on the internal network. Put certificates in `infra/certs/`. [DEPLOYMENT_RUNBOOK.md](DEPLOYMENT_RUNBOOK.md) covers self-signed, mkcert and Let's Encrypt.

### Option B: systemd + reverse proxy

`infra/systemd/atteddel.service` runs one Uvicorn worker from `/opt/atteddel`. Before you use it:

- create a dedicated user and set `User=atteddel` (the file currently says `root`);
- bind to `127.0.0.1` when a local proxy or tunnel fronts it (the file uses `0.0.0.0`);
- keep `--workers 1`.

### First administrator

With an empty database, either open `/setup` and enter `BOOTSTRAP_TOKEN`, or run `python -m scripts.create_admin` on the server.

### Release procedure

1. Back up the database and `BIOMETRIC_KEY` (see [database.md](database.md)).
2. `npm --prefix frontend ci && npm --prefix frontend run build`.
3. `python -m alembic -c backend/alembic.ini upgrade head`.
4. Restart the backend and check `/health` (database `connected`, AI `ready`, the expected `gallery_size`).
5. Sign in as each role and open one attendance session.

Rollback: stop, restore the backup, redeploy the previous build, and downgrade Alembic only to a revision you have rehearsed.

### Cloudflare

- Turn on **SSL/TLS → Edge Certificates → Always Use HTTPS**. On 8 December 2026, `http://sams.joyson01.me/` returned 200 instead of redirecting.
- Leave caching off for `/api/*`, which already shows `cf-cache-status: DYNAMIC`.

## Demo without internet

The local app needs no network once dependencies and the model are installed. To demo with your real roster locally, follow "Switching the local app to another database file" in [database.md](database.md). To demo with fictional data only, run `python -m scripts.submission_demo`, which uses a temporary database on port 8021 with no face recognition.
