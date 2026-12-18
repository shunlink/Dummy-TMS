#!/usr/bin/env bash
# Apply a deploy archive on the VPS without touching server-only files.
# Supports .tar.gz / .tgz (preferred) or .zip
#
# Usage (on VPS, from app directory):
#   chmod +x scripts/vps-apply-deploy.sh
#   ./scripts/vps-apply-deploy.sh /path/to/tms-deploy-YYYYMMDD-HHMM.tar.gz
#
set -euo pipefail

ARCHIVE="${1:?Usage: $0 /path/to/tms-deploy.tar.gz|.zip}"
APP_DIR="${2:-$(cd "$(dirname "$0")/.." && pwd)}"

cd "$APP_DIR"

if [[ ! -f "$ARCHIVE" ]]; then
  echo "Archive not found: $ARCHIVE" >&2
  exit 1
fi

_apply_archive() {
  case "$ARCHIVE" in
    *.tar.gz|*.tgz)
      tar -xzf "$ARCHIVE" -C "$APP_DIR" \
        --exclude='./docker-compose.yml' \
        --exclude='./.env' \
        --exclude='./.env.production' \
        --exclude='./.env.staging' \
        --exclude='./.env.local'
      ;;
    *.zip)
      unzip -o "$ARCHIVE" \
        -x 'docker-compose.yml' \
        -x '.env' \
        -x '.env.production' \
        -x '.env.staging' \
        -x '.env.local'
      ;;
    *)
      echo "Unsupported archive (use .tar.gz, .tgz, or .zip): $ARCHIVE" >&2
      exit 1
      ;;
  esac
}

_apply_archive

STALE_LIST="$APP_DIR/scripts/deploy-stale-paths.txt"
if [[ -f "$STALE_LIST" ]]; then
  while IFS= read -r rel || [[ -n "$rel" ]]; do
    rel="${rel%%#*}"
    rel="$(echo "$rel" | xargs)"
    [[ -z "$rel" ]] && continue
    if [[ -e "$APP_DIR/$rel" ]]; then
      rm -f "$APP_DIR/$rel"
      echo "Removed stale deploy file: $rel"
    fi
  done < "$STALE_LIST"
fi

if [[ ! -f docker-compose.yml ]]; then
  if [[ -f docker-compose.production.yml ]]; then
    echo "No docker-compose.yml — creating from docker-compose.production.yml"
    cp docker-compose.production.yml docker-compose.yml
  else
    echo "Missing docker-compose.yml and docker-compose.production.yml — fix before compose up." >&2
    exit 1
  fi
fi

docker compose build
docker compose up -d

echo "Done. Logs: docker compose logs -f app worker-email"
