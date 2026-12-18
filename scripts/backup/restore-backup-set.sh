#!/usr/bin/env bash
# Restore exactly one nightly backup set (postgres + uploads). Never mix sets from different days.
#
# Usage:
#   ./scripts/backup/restore-backup-set.sh --set-dir /path/to/backups/nightly/2026-01-01T02-15-00Z \
#     --i-understand-production-data-loss
#
# From Google Drive:
#   rclone copy gdrive:TMS-Backups/2026-01-01T02-15-00Z /opt/tms/restore-incoming/
#   ./scripts/backup/restore-backup-set.sh --set-dir /opt/tms/restore-incoming --i-understand-production-data-loss
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env.production}"
SET_DIR=""
CONFIRM=false
STRICT=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --set-dir) SET_DIR="$2"; shift 2 ;;
    --i-understand-production-data-loss) CONFIRM=true; shift ;;
    --strict) STRICT=true; shift ;;
    *) echo "Unknown arg: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "$SET_DIR" ]] || [[ ! -d "$SET_DIR" ]]; then
  echo "Usage: $0 --set-dir DIR --i-understand-production-data-loss" >&2
  exit 1
fi

if [[ "$CONFIRM" != true ]]; then
  echo "Refusing restore without --i-understand-production-data-loss" >&2
  exit 1
fi

if [[ ! -f "$SET_DIR/manifest.json" ]]; then
  echo "Missing manifest.json in $SET_DIR" >&2
  exit 1
fi

MANIFEST_STATUS="$(python3 -c "import json; print(json.load(open('$SET_DIR/manifest.json'))['status'])" 2>/dev/null || echo "")"
if [[ "$MANIFEST_STATUS" != "uploaded_verified" ]] && [[ "$MANIFEST_STATUS" != "upload_skipped" ]]; then
  echo "Refusing restore: manifest status is '$MANIFEST_STATUS' (need uploaded_verified or upload_skipped)" >&2
  exit 1
fi

if [[ -f "$SET_DIR/checksums.sha256" ]]; then
  (cd "$SET_DIR" && sha256sum -c checksums.sha256)
fi

# shellcheck source=scripts/backup/load-env.sh
source "$SCRIPT_DIR/load-env.sh"
load_dotenv_file "$ENV_FILE"

POSTGRES_USER="${POSTGRES_USER:-tms}"
POSTGRES_DB="${POSTGRES_DB:-tms}"

COMPOSE=(docker compose)
if [[ -f docker-compose.yml ]]; then
  :
elif [[ -f docker-compose.production.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.production.yml)
else
  echo "No compose file" >&2
  exit 1
fi

cd "$APP_DIR"

PG_DUMP="$SET_DIR/postgres.dump"
UPLOADS_TAR="$SET_DIR/tms_uploads.tar.gz"
if [[ -f "$SET_DIR/postgres.dump.gpg" ]]; then
  echo "Decrypt postgres.dump.gpg (BACKUP_GPG_PASSPHRASE_FILE required)"
  gpg --batch --decrypt -o "$SET_DIR/postgres.dump" "$SET_DIR/postgres.dump.gpg"
  PG_DUMP="$SET_DIR/postgres.dump"
fi
if [[ -f "$SET_DIR/tms_uploads.tar.gz.gpg" ]]; then
  gpg --batch --decrypt -o "$SET_DIR/tms_uploads.tar.gz" "$SET_DIR/tms_uploads.tar.gz.gpg"
  UPLOADS_TAR="$SET_DIR/tms_uploads.tar.gz"
fi

if [[ ! -f "$PG_DUMP" ]]; then
  echo "postgres.dump not found in set" >&2
  exit 1
fi

echo "==> Stop app and worker"
"${COMPOSE[@]}" stop app worker-email 2>/dev/null || true

echo "==> Ensure database is up"
"${COMPOSE[@]}" up -d db
for _ in $(seq 1 30); do
  if "${COMPOSE[@]}" exec -T db pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "==> pg_restore"
cat "$PG_DUMP" | "${COMPOSE[@]}" exec -T db pg_restore \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl

if [[ -f "$UPLOADS_TAR" ]]; then
  echo "==> Restore uploads volume"
  UPLOADS_VOLUME="$(docker volume ls -q | grep -E 'tms_staging_uploads|tms_uploads' | grep -v '_db$' | head -n1 || true)"
  if [[ -z "$UPLOADS_VOLUME" ]]; then
    "${COMPOSE[@]}" up -d --no-start app 2>/dev/null || true
    UPLOADS_VOLUME="$(docker volume ls -q | grep -E 'tms_staging_uploads|tms_uploads' | grep -v '_db$' | head -n1 || true)"
  fi
  if [[ -n "$UPLOADS_VOLUME" ]]; then
    docker run --rm \
      -v "${UPLOADS_VOLUME}:/data" \
      -v "$SET_DIR:/backup:ro" \
      alpine:3.22 \
      sh -c "rm -rf /data/* /data/.[!.]* 2>/dev/null; tar -xzf /backup/$(basename "$UPLOADS_TAR") -C /data"
  fi
fi

if [[ "$STRICT" == true ]] && [[ -f "$UPLOADS_TAR" ]]; then
  DB_ATTACH="$("${COMPOSE[@]}" exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
    'SELECT COUNT(*)::int FROM "DocumentAttachment";' || echo 0)"
  FILE_COUNT="$(docker run --rm -v "${UPLOADS_VOLUME}:/data:ro" alpine:3.22 find /data -type f | wc -l | tr -d ' ')"
  echo "DocumentAttachment rows: $DB_ATTACH · files on volume: $FILE_COUNT"
  if [[ "$DB_ATTACH" -gt "$FILE_COUNT" ]]; then
    echo "WARN (strict): more DB attachments than files on disk" >&2
    exit 1
  fi
fi

echo "==> Start stack"
"${COMPOSE[@]}" up -d --build

sleep 5
curl -sf "http://127.0.0.1:3000/api/health" && echo "Health OK" || echo "WARN: health check failed — check logs"

echo "Restore complete from backup set: $(basename "$SET_DIR")"