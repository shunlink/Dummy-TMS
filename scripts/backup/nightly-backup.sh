#!/usr/bin/env bash
# Nightly TMS backup set: PostgreSQL + uploads → local dir → Google Drive (rclone) → email report.
#
# Usage (on VPS):
#   chmod +x scripts/backup/nightly-backup.sh
#   ./scripts/backup/nightly-backup.sh
#   # or: bash /opt/tms/scripts/backup/nightly-backup.sh
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
if [[ -n "${ENV_FILE:-}" ]]; then
  :
elif [[ -f "$APP_DIR/.env.production" ]]; then
  ENV_FILE="$APP_DIR/.env.production"
elif [[ -f "$APP_DIR/.env.staging" ]]; then
  ENV_FILE="$APP_DIR/.env.staging"
else
  ENV_FILE="$APP_DIR/.env.production"
fi
BACKUP_LOCAL_DIR="${BACKUP_LOCAL_DIR:-$APP_DIR/backups/nightly}"
BACKUP_QUIESCE="${BACKUP_QUIESCE:-true}"
BACKUP_SKIP_UPLOAD="${BACKUP_SKIP_UPLOAD:-0}"
BACKUP_ENCRYPT="${BACKUP_ENCRYPT:-0}"
BACKUP_GPG_PASSPHRASE_FILE="${BACKUP_GPG_PASSPHRASE_FILE:-}"
BACKUP_RCLONE_REMOTE="${BACKUP_RCLONE_REMOTE:-gdrive}"
BACKUP_GDRIVE_PATH="${BACKUP_GDRIVE_PATH:-TMS-Backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-90}"
BACKUP_LOCAL_KEEP="${BACKUP_LOCAL_KEEP:-3}"
LOCK_FILE="${BACKUP_LOCK_FILE:-/var/run/tms-backup.lock}"

FAILED_STEP=""
LOG_TAIL=""
RUN_DIR=""
BACKUP_SET_ID=""
QUIESCE_WAS=false

cd "$APP_DIR"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing env: $ENV_FILE" >&2
  exit 1
fi

# shellcheck source=scripts/backup/load-env.sh
source "$SCRIPT_DIR/load-env.sh"
load_dotenv_file "$ENV_FILE"

POSTGRES_USER="${POSTGRES_USER:-tms}"
POSTGRES_DB="${POSTGRES_DB:-tms}"

COMPOSE=(docker compose)
if [[ "$ENV_FILE" == *".env.staging" ]] && [[ -f docker-compose.staging.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.staging.yml)
elif [[ "$ENV_FILE" == *".env.production" ]] && [[ -f docker-compose.production.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.production.yml)
elif [[ -f docker-compose.yml ]]; then
  :
elif [[ -f docker-compose.production.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.production.yml)
elif [[ -f docker-compose.staging.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.staging.yml)
else
  echo "ERROR: No docker-compose.yml / docker-compose.production.yml / docker-compose.staging.yml" >&2
  exit 1
fi

_app_image_id() {
  local id
  id="$("${COMPOSE[@]}" images -q app 2>/dev/null | head -n1 || true)"
  if [[ -z "$id" ]]; then
    id="$(docker images -q tms-app 2>/dev/null | head -n1 || true)"
  fi
  echo "$id"
}

die() {
  FAILED_STEP="${1:-unknown}"
  echo "ERROR: backup failed at step: $FAILED_STEP" >&2
  [[ -n "${2:-}" ]] && echo "       $2" >&2
  exit 1
}

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  FAILED_STEP="flock"
  echo "Another backup is running (lock: $LOCK_FILE)" >&2
  _send_report fail "Another backup is already running"
  exit 1
fi

STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
BACKUP_SET_ID="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
RUN_DIR="$BACKUP_LOCAL_DIR/$BACKUP_SET_ID"
mkdir -p "$RUN_DIR" "$BACKUP_LOCAL_DIR"

START_SEC=$SECONDS

_on_exit() {
  local code=$?
  if [[ "$QUIESCE_WAS" == true ]]; then
    "${COMPOSE[@]}" start app worker-email 2>/dev/null || true
  fi
  if [[ $code -ne 0 ]] && [[ -n "$FAILED_STEP" ]]; then
    _send_report fail "Failed at step: $FAILED_STEP"
  fi
}

_docker_run_app() {
  # `docker compose run app` fails on some VPS builds ("no such service: app") — use the app image directly.
  local img
  img="$(_app_image_id)"
  if [[ -z "$img" ]]; then
    echo "WARN: tms app image not found — skip container step" >&2
    return 1
  fi
  # Do not mount $APP_DIR on /app — that hides node_modules from the image (resend, tsx, etc.).
  docker run --rm \
    -e "BACKUP_NOTIFY_EMAILS=${BACKUP_NOTIFY_EMAILS:-}" \
    -e "RESEND_API_KEY=${RESEND_API_KEY:-}" \
    -e "MAIL_FROM=${MAIL_FROM:-}" \
    -v "$RUN_DIR:$RUN_DIR" \
    -v "$APP_DIR/scripts/backup:/app/scripts/backup:ro" \
    -w /app \
    "$img" "$@"
}
trap _on_exit EXIT

_send_report() {
  local st="${1:-fail}"
  local msg="${2:-}"
  if [[ ! -f "$RUN_DIR/manifest.json" ]] && [[ -f "$RUN_DIR/run-meta.json" ]]; then
    _finalize_manifest "${st}"
  fi
  if [[ -z "$RUN_DIR" ]] || [[ ! -d "$RUN_DIR" ]]; then
    return 0
  fi
  if command -v docker >/dev/null 2>&1; then
    if [[ -z "${BACKUP_NOTIFY_EMAILS:-}" ]]; then
      echo "WARN: BACKUP_NOTIFY_EMAILS is not set in $ENV_FILE — no email sent" >&2
      return 0
    fi
    if [[ -z "${RESEND_API_KEY:-}" ]] || [[ -z "${MAIL_FROM:-}" ]]; then
      echo "WARN: RESEND_API_KEY or MAIL_FROM missing — no email sent" >&2
      return 0
    fi
    echo "==> Sending backup report email"
    if ! _docker_run_app npx tsx --tsconfig tsconfig.worker.json scripts/backup/send-backup-report.ts \
      --status="$st" \
      --run-dir="$RUN_DIR" \
      --message="$msg"; then
      echo "WARN: backup report email failed (see output above)" >&2
    fi
  fi
}

_finalize_manifest() {
  local st="${1:-pending_upload}"
  local dur=$((SECONDS - START_SEC))
  local mig dbsize hostname_
  mig="$(tr -d '\n\r' < "$RUN_DIR/prisma_migration_head.txt" 2>/dev/null || true)"
  dbsize="$(tr -d '\n\r ' < "$RUN_DIR/database_size_bytes.txt" 2>/dev/null || true)"
  hostname_="$(hostname -f 2>/dev/null || hostname)"
  if command -v python3 >/dev/null 2>&1; then
    BACKUP_SET_ID="$BACKUP_SET_ID" STARTED_AT="$STARTED_AT" RUN_DIR="$RUN_DIR" \
      BACKUP_LOCAL_DIR="$BACKUP_LOCAL_DIR" POSTGRES_USER="$POSTGRES_USER" POSTGRES_DB="$POSTGRES_DB" \
      BACKUP_GDRIVE_PATH="$BACKUP_GDRIVE_PATH" BACKUP_QUIESCE="$BACKUP_QUIESCE" BACKUP_ENCRYPT="$BACKUP_ENCRYPT" \
      MIG_HEAD="$mig" DB_SIZE="$dbsize" HOSTNAME_="$hostname_" DUR="$dur" \
      python3 - <<'PY' > "$RUN_DIR/run-meta.json"
import json, os
print(json.dumps({
  "backup_set_id": os.environ["BACKUP_SET_ID"],
  "started_at": os.environ["STARTED_AT"],
  "hostname": os.environ["HOSTNAME_"],
  "quiesce": os.environ.get("BACKUP_QUIESCE", "true") == "true",
  "encrypted": os.environ.get("BACKUP_ENCRYPT", "0") == "1",
  "backup_local_dir": os.environ["BACKUP_LOCAL_DIR"],
  "postgres_user": os.environ["POSTGRES_USER"],
  "postgres_db": os.environ["POSTGRES_DB"],
  "gdrive_path": f"{os.environ['BACKUP_GDRIVE_PATH']}/{os.environ['BACKUP_SET_ID']}",
  "duration_seconds": int(os.environ.get("DUR", "0")),
  "prisma_migration_head": os.environ.get("MIG_HEAD") or None,
  "database_size_bytes": int(os.environ["DB_SIZE"]) if os.environ.get("DB_SIZE", "").isdigit() else None,
}, indent=2))
PY
  else
    printf '{"backup_set_id":"%s","started_at":"%s","backup_local_dir":"%s","duration_seconds":%s}\n' \
      "$BACKUP_SET_ID" "$STARTED_AT" "$BACKUP_LOCAL_DIR" "$dur" > "$RUN_DIR/run-meta.json"
  fi
  if command -v node >/dev/null 2>&1; then
    node "$APP_DIR/scripts/backup/finalize-backup-set.mjs" "$RUN_DIR" "$st"
  else
    docker run --rm \
      -v "$RUN_DIR:$RUN_DIR" \
      -v "$APP_DIR/scripts/backup/finalize-backup-set.mjs:/finalize.mjs:ro" \
      node:20-alpine \
      node /finalize.mjs "$RUN_DIR" "$st"
  fi
}

echo "==> Using compose: ${COMPOSE[*]}"
echo "==> Env file: $ENV_FILE"
echo "==> Postgres: $POSTGRES_USER@$POSTGRES_DB"

if ! "${COMPOSE[@]}" ps --status running db 2>/dev/null | grep -qE '\bdb\b'; then
  die "db_not_running" "Start the stack: ${COMPOSE[*]} up -d db"
fi

if [[ "$BACKUP_QUIESCE" == "true" ]]; then
  QUIESCE_WAS=true
  echo "==> Quiesce: stopping app and worker-email"
  "${COMPOSE[@]}" stop app worker-email 2>/dev/null || true
fi

echo "==> PostgreSQL dump"
if ! "${COMPOSE[@]}" exec -T db pg_dump \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --format=custom \
  --no-owner \
  --no-acl \
  > "$RUN_DIR/postgres.dump"; then
  die "pg_dump" "Check POSTGRES_USER/POSTGRES_DB match the running db container."
fi

echo "==> Uploads volume"
UPLOADS_VOLUME="$(docker volume ls -q | grep -E 'tms_staging_uploads|tms_uploads' | grep -v '_db$' | head -n1 || true)"
if [[ -n "$UPLOADS_VOLUME" ]]; then
  if ! docker run --rm \
    -v "${UPLOADS_VOLUME}:/data:ro" \
    -v "$RUN_DIR:/backup" \
    alpine:3.22 \
    sh -c "tar -C /data -czf /backup/tms_uploads.tar.gz ."; then
    die "uploads_tar"
  fi
else
  echo "WARN: tms_uploads volume not found" >&2
  touch "$RUN_DIR/tms_uploads.tar.gz"
fi

if [[ "$BACKUP_QUIESCE" == "true" ]]; then
  echo "==> Resume app"
  "${COMPOSE[@]}" start app worker-email 2>/dev/null || true
  QUIESCE_WAS=false
fi

if [[ "$BACKUP_ENCRYPT" == "1" ]]; then
  echo "==> GPG encrypt artifacts"
  if [[ -z "$BACKUP_GPG_PASSPHRASE_FILE" ]] || [[ ! -f "$BACKUP_GPG_PASSPHRASE_FILE" ]]; then
    die "gpg_config" "Set BACKUP_GPG_PASSPHRASE_FILE or BACKUP_ENCRYPT=0"
  fi
  gpg --batch --yes --passphrase-file "$BACKUP_GPG_PASSPHRASE_FILE" -c "$RUN_DIR/postgres.dump"
  gpg --batch --yes --passphrase-file "$BACKUP_GPG_PASSPHRASE_FILE" -c "$RUN_DIR/tms_uploads.tar.gz"
  rm -f "$RUN_DIR/postgres.dump" "$RUN_DIR/tms_uploads.tar.gz"
fi

echo "==> Table counts and DB metadata"
"${COMPOSE[@]}" exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA -F'|' \
  < "$APP_DIR/scripts/backup/table-counts.sql" > "$RUN_DIR/table-counts.tsv" || true

"${COMPOSE[@]}" exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
  "SELECT pg_database_size(current_database());" > "$RUN_DIR/database_size_bytes.txt" || true

"${COMPOSE[@]}" exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
  "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1;" \
  > "$RUN_DIR/prisma_migration_head.txt" || true

_finalize_manifest "pending_upload" || die "manifest" "finalize-backup-set.mjs failed"
if [[ ! -f "$RUN_DIR/manifest.json" ]]; then
  die "manifest" "missing manifest.json after finalize"
fi

if [[ "$BACKUP_SKIP_UPLOAD" == "1" ]]; then
  echo "BACKUP_SKIP_UPLOAD=1 — skipping rclone"
  _finalize_manifest "upload_skipped"
  cp "$RUN_DIR/manifest.json" "$BACKUP_LOCAL_DIR/last-manifest.json"
  _send_report ok "Local backup only (upload skipped)"
  trap - EXIT
  exit 0
fi

if ! command -v rclone >/dev/null 2>&1; then
  die "rclone_missing" "Install rclone or set BACKUP_SKIP_UPLOAD=1 for local-only test"
fi

REMOTE_PATH="${BACKUP_RCLONE_REMOTE}:${BACKUP_GDRIVE_PATH}/${BACKUP_SET_ID}"
echo "==> rclone copy → $REMOTE_PATH"
if ! rclone copy "$RUN_DIR" "$REMOTE_PATH" --transfers 2 --retries 3; then
  _finalize_manifest "upload_failed"
  die "rclone_copy" "Remote: $REMOTE_PATH — run: rclone listremotes"
fi

echo "==> rclone check"
if ! rclone check "$RUN_DIR" "$REMOTE_PATH" --one-way; then
  _finalize_manifest "upload_failed"
  die "rclone_check" "Upload did not match local files"
fi

_finalize_manifest "uploaded_verified"
rclone copy "$RUN_DIR/manifest.json" "$REMOTE_PATH/" --retries 2 || true

cp "$RUN_DIR/manifest.json" "$BACKUP_LOCAL_DIR/last-manifest.json"
if [[ -f "$RUN_DIR/manifest.json" ]] && command -v python3 >/dev/null 2>&1; then
  python3 -c "import json; print(json.dumps(json.load(open('$RUN_DIR/manifest.json'))))" \
    >> "$BACKUP_LOCAL_DIR/manifest-chain.jsonl"
fi

echo "==> Local retention (keep $BACKUP_LOCAL_KEEP sets)"
find "$BACKUP_LOCAL_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' 2>/dev/null \
  | sort -rn | tail -n +$((BACKUP_LOCAL_KEEP + 1)) | cut -d' ' -f2- | while read -r old; do
  rm -rf "$old"
done

if [[ "${BACKUP_RETENTION_DAYS:-0}" -gt 0 ]]; then
  echo "==> Remote retention (files older than ${BACKUP_RETENTION_DAYS}d under ${BACKUP_GDRIVE_PATH})"
  rclone delete "${BACKUP_RCLONE_REMOTE}:${BACKUP_GDRIVE_PATH}" --min-age "${BACKUP_RETENTION_DAYS}d" -r 2>/dev/null || true
fi

_send_report ok ""
trap - EXIT
echo "Backup complete: $BACKUP_SET_ID"