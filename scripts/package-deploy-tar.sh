#!/usr/bin/env bash
# Create a VPS deploy .tar.gz (Mac/Linux/Git Bash).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TIMESTAMP="$(date +%Y%m%d-%H%M)"
DIST="$ROOT/dist"
TAR="$DIST/tms-deploy-$TIMESTAMP.tar.gz"
STAGING="$(mktemp -d)"

mkdir -p "$DIST"
rsync -a --delete \
  --exclude node_modules \
  --exclude .next \
  --exclude out \
  --exclude build \
  --exclude .git \
  --exclude dist \
  --exclude .cursor \
  --exclude public/uploads \
  --exclude docker-compose.yml \
  --exclude .env \
  --exclude .env.production \
  --exclude .env.staging \
  --exclude '*.zip' \
  --exclude '*.tar.gz' \
  --exclude '*.tgz' \
  "$ROOT/" "$STAGING/"

tar -C "$STAGING" -czf "$TAR" .
rm -rf "$STAGING"

echo "Created: $TAR"
echo "On VPS: ./scripts/vps-apply-deploy.sh /path/to/$(basename "$TAR")"