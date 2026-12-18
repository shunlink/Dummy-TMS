#!/usr/bin/env bash
# Send a test backup report for the latest (or given) backup set.
#
# Usage:
#   ./scripts/backup/test-backup-email.sh
#   ./scripts/backup/test-backup-email.sh /opt/testing/tms/backups/nightly/2026-11-19T06-36-01Z
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$APP_DIR"

if [[ -n "${1:-}" ]]; then
  RUN_DIR="$1"
else
  RUN_DIR="$(find "${BACKUP_LOCAL_DIR:-$APP_DIR/backups/nightly}" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort | tail -n1)"
fi

if [[ -z "$RUN_DIR" ]] || [[ ! -d "$RUN_DIR" ]]; then
  echo "No backup set directory found" >&2
  exit 1
fi

# shellcheck source=scripts/backup/load-env.sh
source "$SCRIPT_DIR/load-env.sh"
if [[ -f "$APP_DIR/.env.staging" ]]; then
  ENV_FILE="$APP_DIR/.env.staging"
elif [[ -f "$APP_DIR/.env.production" ]]; then
  ENV_FILE="$APP_DIR/.env.production"
else
  echo "Missing .env.staging or .env.production" >&2
  exit 1
fi
load_dotenv_file "$ENV_FILE"

COMPOSE=(docker compose)
if [[ "$ENV_FILE" == *staging* ]] && [[ -f docker-compose.staging.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.staging.yml)
elif [[ "$ENV_FILE" == *production* ]] && [[ -f docker-compose.production.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.production.yml)
elif [[ -f docker-compose.production.yml ]]; then
  COMPOSE=(docker compose -f docker-compose.production.yml)
fi

APP_IMG="$("${COMPOSE[@]}" images -q app 2>/dev/null | head -n1)"
[[ -n "$APP_IMG" ]] || APP_IMG="$(docker images -q tms-app 2>/dev/null | head -n1)"
if [[ -z "$APP_IMG" ]]; then
  echo "App image not found — run docker compose build app first" >&2
  exit 1
fi

echo "Env: $ENV_FILE"
echo "Recipients: ${BACKUP_NOTIFY_EMAILS:-(empty)}"
echo "Run dir: $RUN_DIR"

docker run --rm \
  -e "BACKUP_NOTIFY_EMAILS=${BACKUP_NOTIFY_EMAILS:-}" \
  -e "RESEND_API_KEY=${RESEND_API_KEY:-}" \
  -e "MAIL_FROM=${MAIL_FROM:-}" \
  -v "$RUN_DIR:$RUN_DIR" \
  -v "$APP_DIR/scripts/backup:/app/scripts/backup:ro" \
  -w /app \
  "$APP_IMG" \
  npx tsx --tsconfig tsconfig.worker.json scripts/backup/send-backup-report.ts \
  --status=ok \
  --run-dir="$RUN_DIR" \
  --message="Manual test from test-backup-email.sh"