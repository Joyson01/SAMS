#!/usr/bin/env bash
# Securely synchronize the SAMS production PostgreSQL database to the local
# PostgreSQL 16 + pgvector Docker container without interrupting production.
set -euo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Load local .env if present (contains only local dev settings, never prod secrets)
if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

PROD_SSH_HOST="${PROD_SSH_HOST:-3.25.252.173}"
PROD_SSH_USER="${PROD_SSH_USER:-ubuntu}"
PROD_SSH_KEY="${PROD_SSH_KEY:-$HOME/.ssh/sams_aws}"
PROD_PG_CONTAINER="${PROD_PG_CONTAINER:-sams-postgres}"
PROD_PG_DB="${PROD_PG_DB:-sams}"
PROD_PG_USER="${PROD_PG_USER:-sams}"

LOCAL_PG_CONTAINER="${LOCAL_PG_CONTAINER:-sams_local_postgres}"
LOCAL_PG_DB="${LOCAL_PG_DB:-sams_local}"
LOCAL_PG_USER="${LOCAL_PG_USER:-sams_dev}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.local-db.yaml}"

DRY_RUN=false
AUTO_CONFIRM=false
SANITIZE_BIOMETRICS=true

usage() {
  cat <<'EOF'
Usage: scripts/sync_production_db.sh [options]

Options:
  --dry-run              Show every step without dumping, downloading, or restoring.
  --yes                  Skip interactive confirmation before overwriting local DB.
  --keep-biometrics      Do not replace restored face_profiles with synthetic dev vectors.
  --host <ip_or_host>    Production SSH host (default: $PROD_SSH_HOST or 3.25.252.173)
  --user <ssh_user>      Production SSH user (default: $PROD_SSH_USER or ubuntu)
  --key <path>           SSH private key path (default: $PROD_SSH_KEY or ~/.ssh/sams_aws)
  -h, --help             Show this help message.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=true; shift ;;
    --yes) AUTO_CONFIRM=true; shift ;;
    --keep-biometrics) SANITIZE_BIOMETRICS=false; shift ;;
    --host) PROD_SSH_HOST="$2"; shift 2 ;;
    --user) PROD_SSH_USER="$2"; shift 2 ;;
    --key) PROD_SSH_KEY="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

TS="$(date +%Y%m%d-%H%M%S)"
BACKUP_BASE="backups"
PROD_DB_DIR="${BACKUP_BASE}/production/database"
PROD_SUM_DIR="${BACKUP_BASE}/production/checksums"
LOCAL_BACKUP_DIR="${BACKUP_BASE}/local"
LOG_DIR="${BACKUP_BASE}/logs"
LOG_FILE="${LOG_DIR}/sync_${TS}.log"

mkdir -p "$PROD_DB_DIR" "$PROD_SUM_DIR" "$LOCAL_BACKUP_DIR" "$LOG_DIR"
chmod 700 "$BACKUP_BASE" "${BACKUP_BASE}/production" "$PROD_DB_DIR" "$PROD_SUM_DIR" "$LOCAL_BACKUP_DIR" "$LOG_DIR"

log() {
  local msg="[$(date '+%Y-%m-%d %H:%M:%S')] $*"
  echo "$msg" | tee -a "$LOG_FILE"
}

run_cmd() {
  if [[ "$DRY_RUN" == true ]]; then
    log "[DRY-RUN] $*"
  else
    "$@"
  fi
}

log "Starting SAMS production -> local DB sync (dry_run=${DRY_RUN})"

# 1. Pre-flight checks
for bin in ssh scp sha256sum docker; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    log "ERROR: Required command '$bin' not found."
    exit 1
  fi
done

if [[ ! -f "$PROD_SSH_KEY" ]]; then
  log "ERROR: SSH private key not found at ${PROD_SSH_KEY}"
  exit 1
fi

SSH_OPTS=(-i "$PROD_SSH_KEY" -o BatchMode=yes -o ConnectTimeout=10)
REMOTE="${PROD_SSH_USER}@${PROD_SSH_HOST}"

if [[ "$DRY_RUN" == false ]]; then
  ssh "${SSH_OPTS[@]}" "$REMOTE" "sudo docker ps --format '{{.Names}}' | grep -qx '${PROD_PG_CONTAINER}'" || {
    log "ERROR: Production container '${PROD_PG_CONTAINER}' is not running or SSH failed."
    exit 1
  }
  log "Verified SSH connectivity and production container '${PROD_PG_CONTAINER}'."
else
  log "[DRY-RUN] Would verify SSH to ${REMOTE} and container ${PROD_PG_CONTAINER}"
fi

# 2. Create and verify production dump (read-only on production)
REMOTE_DUMP="sams_backup_${TS}.dump"
LOCAL_DUMP="${PROD_DB_DIR}/sams_prod_${TS}.dump"
LOCAL_SUM="${PROD_SUM_DIR}/sams_prod_${TS}.dump.sha256"

if [[ "$DRY_RUN" == true ]]; then
  log "[DRY-RUN] Would run pg_dump -Fc inside ${PROD_PG_CONTAINER} -> ~/${REMOTE_DUMP}"
  log "[DRY-RUN] Would verify TOC via pg_restore -l and compute remote SHA-256"
  log "[DRY-RUN] Would scp ${REMOTE}:~/${REMOTE_DUMP} -> ${LOCAL_DUMP} and verify SHA-256"
else
  REMOTE_SHA="$(ssh "${SSH_OPTS[@]}" "$REMOTE" "
    set -euo pipefail
    umask 077
    sudo docker exec '${PROD_PG_CONTAINER}' pg_dump -U '${PROD_PG_USER}' -d '${PROD_PG_DB}' -Fc > ~/'${REMOTE_DUMP}'
    test -s ~/'${REMOTE_DUMP}'
    sudo docker exec -i '${PROD_PG_CONTAINER}' pg_restore -l < ~/'${REMOTE_DUMP}' >/dev/null
    sha256sum ~/'${REMOTE_DUMP}' | awk '{print \$1}'
  ")"
  log "Production backup created and pg_restore -l verified (SHA-256: ${REMOTE_SHA})."

  scp "${SSH_OPTS[@]}" "${REMOTE}:~/${REMOTE_DUMP}" "$LOCAL_DUMP"
  chmod 600 "$LOCAL_DUMP"
  LOCAL_SHA="$(sha256sum "$LOCAL_DUMP" | awk '{print $1}')"

  if [[ "$REMOTE_SHA" != "$LOCAL_SHA" ]]; then
    log "ERROR: Checksum mismatch (remote=${REMOTE_SHA}, local=${LOCAL_SHA}). Aborting."
    exit 1
  fi
  sha256sum "$LOCAL_DUMP" > "$LOCAL_SUM"
  chmod 600 "$LOCAL_SUM"
  ssh "${SSH_OPTS[@]}" "$REMOTE" "rm -f ~/'${REMOTE_DUMP}'"
  log "Downloaded and verified ${LOCAL_DUMP} (SHA-256 match)."
fi

# 3. Ensure local PostgreSQL container is up
if [[ "$DRY_RUN" == true ]]; then
  log "[DRY-RUN] Would ensure ${LOCAL_PG_CONTAINER} is running via ${COMPOSE_FILE}"
else
  docker compose -f "$COMPOSE_FILE" --env-file .env up -d --wait
  docker exec "$LOCAL_PG_CONTAINER" psql -U "$LOCAL_PG_USER" -d "$LOCAL_PG_DB" -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null
  log "Local PostgreSQL container '${LOCAL_PG_CONTAINER}' healthy with pgvector enabled."
fi

# 4. Explicit confirmation before replacing local database
if [[ "$DRY_RUN" == true ]]; then
  log "[DRY-RUN] Would prompt for explicit confirmation before backing up and replacing ${LOCAL_PG_DB}"
  log "[DRY-RUN] Would back up ${LOCAL_PG_DB} -> ${LOCAL_BACKUP_DIR}/sams_local_${TS}.dump"
  log "[DRY-RUN] Would restore ${LOCAL_DUMP} into ${LOCAL_PG_DB} and run alembic upgrade head"
  exit 0
fi

if [[ "$AUTO_CONFIRM" == false ]]; then
  echo ""
  echo "WARNING: This will replace the contents of local PostgreSQL database '${LOCAL_PG_DB}'."
  echo "A backup of the current local database will be saved first to ${LOCAL_BACKUP_DIR}/."
  read -r -p "Type RESTORE to continue: " CONFIRM
  if [[ "$CONFIRM" != "RESTORE" ]]; then
    log "Restore aborted by user. Production dump remains safely stored at ${LOCAL_DUMP}."
    exit 1
  fi
fi

# 5. Back up existing local PostgreSQL database before restore
LOCAL_PRE_DUMP="${LOCAL_BACKUP_DIR}/sams_local_${TS}.dump"
docker exec "$LOCAL_PG_CONTAINER" pg_dump -U "$LOCAL_PG_USER" -d "$LOCAL_PG_DB" -Fc > "$LOCAL_PRE_DUMP"
chmod 600 "$LOCAL_PRE_DUMP"
sha256sum "$LOCAL_PRE_DUMP" > "${LOCAL_PRE_DUMP}.sha256"
chmod 600 "${LOCAL_PRE_DUMP}.sha256"
log "Saved pre-restore local PostgreSQL backup to ${LOCAL_PRE_DUMP}."

# 6. Restore production dump into clean public schema in local PostgreSQL
docker exec "$LOCAL_PG_CONTAINER" psql -U "$LOCAL_PG_USER" -d "$LOCAL_PG_DB" -v ON_ERROR_STOP=1 -c "
  DROP SCHEMA public CASCADE;
  CREATE SCHEMA public AUTHORIZATION ${LOCAL_PG_USER};
  CREATE EXTENSION IF NOT EXISTS vector;
" >/dev/null

docker exec -i "$LOCAL_PG_CONTAINER" pg_restore -U "$LOCAL_PG_USER" -d "$LOCAL_PG_DB" \
  --no-owner --no-privileges --role="$LOCAL_PG_USER" --exit-on-error < "$LOCAL_DUMP"
log "Restored production dump into '${LOCAL_PG_DB}'."

# 7. Run local Alembic migrations
PY_BIN=".venv-attedel/bin/python"
if [[ ! -x "$PY_BIN" ]]; then
  PY_BIN="python3"
fi
"$PY_BIN" -m alembic -c backend/alembic.ini upgrade head
log "Alembic migrations verified/upgraded to head."

# 8. Sanitize face_profiles with local biometric key so production key is never required
if [[ "$SANITIZE_BIOMETRICS" == true ]]; then
  "$PY_BIN" - <<'PY'
import asyncio, hashlib, json
import numpy as np
from sqlalchemy import text
from backend.app.core.biometrics import cipher
from backend.app.database.session import AsyncSessionLocal

async def sanitize():
    f = cipher()
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(text("SELECT id FROM face_profiles ORDER BY id"))).fetchall()
        for (pid,) in rows:
            seed = int.from_bytes(hashlib.sha256(str(pid).encode()).digest()[:4], "big")
            rng = np.random.default_rng(seed)
            vec = rng.normal(size=512).astype(np.float32)
            vec = (vec / np.linalg.norm(vec)).tolist()
            payload = {"v": 1, "ciphertext": f.encrypt(json.dumps(vec, separators=(",", ":"), allow_nan=False).encode()).decode()}
            await db.execute(
                text("UPDATE face_profiles SET embedding_data = CAST(:val AS jsonb), image_path = NULL WHERE id = :id"),
                {"val": json.dumps(payload), "id": pid},
            )
        await db.commit()
    print(f"Sanitized {len(rows)} local face_profiles templates.")

asyncio.run(sanitize())
PY
  log "Sanitized local face_profiles templates using local biometric key."
fi

# 9. Print aggregate table count comparison
PROD_COUNTS="${PROD_SUM_DIR}/prod_counts_${TS}.txt"
LOCAL_COUNTS="${PROD_SUM_DIR}/local_counts_${TS}.txt"

ssh "${SSH_OPTS[@]}" "$REMOTE" "sudo docker exec '${PROD_PG_CONTAINER}' psql -U '${PROD_PG_USER}' -d '${PROD_PG_DB}' -Atc \"
  SELECT format('SELECT %L AS tbl, count(*) AS cnt FROM %I.%I;', tablename, schemaname, tablename)
  FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
\" | sudo docker exec -i '${PROD_PG_CONTAINER}' psql -U '${PROD_PG_USER}' -d '${PROD_PG_DB}' -At" > "$PROD_COUNTS"

docker exec "$LOCAL_PG_CONTAINER" psql -U "$LOCAL_PG_USER" -d "$LOCAL_PG_DB" -Atc "
  SELECT format('SELECT %L AS tbl, count(*) AS cnt FROM %I.%I;', tablename, schemaname, tablename)
  FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
" | docker exec -i "$LOCAL_PG_CONTAINER" psql -U "$LOCAL_PG_USER" -d "$LOCAL_PG_DB" -At > "$LOCAL_COUNTS"

chmod 600 "$PROD_COUNTS" "$LOCAL_COUNTS"
log "Table count diff (production vs local):"
diff -u "$PROD_COUNTS" "$LOCAL_COUNTS" || true
log "Synchronization completed successfully."
