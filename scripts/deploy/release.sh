#!/usr/bin/env bash
#
# Deploy the unpacked CI "build" artifact over a git checkout, migrate, reload PM2 and health-check.
#
#   ARTIFACT_DIR=/tmp/aasb-build REF=origin/main bash scripts/deploy/release.sh
#
# The artifact must come from the same commit as REF. It is the tested JavaScript; the git checkout supplies
# package.json, the lockfile, Prisma migrations and the workspace layout. See docs/deployment.md.
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/aasbtech-app-v1}"
ARTIFACT_DIR="${ARTIFACT_DIR:-}"
REF="${REF:-origin/main}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/aasb}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/readyz}"
PM2_CONFIG="${PM2_CONFIG:-deploy/ecosystem.config.cjs}"

if [[ -z "$ARTIFACT_DIR" ]]; then
  echo "ARTIFACT_DIR is required (the unpacked CI artifact)" >&2
  exit 1
fi

DIRS=(apps/api/dist apps/web/dist packages/contracts/dist)

for dir in "${DIRS[@]}"; do
  if [[ ! -d "$ARTIFACT_DIR/$dir" ]]; then
    echo "artifact is missing $dir" >&2
    exit 1
  fi
done

cd "$APP_DIR"

if [[ ! -f .env ]]; then
  echo "missing $APP_DIR/.env — copy deploy/staging.env.example first" >&2
  exit 1
fi

permissions="$(stat -c '%a' .env)"
if [[ "$permissions" != "600" ]]; then
  echo "warning: .env permissions are $permissions, expected 600" >&2
fi

echo "==> fetching $REF"
git fetch --prune origin
git checkout --force "$REF"

echo "==> installing dependencies and generating the Prisma client"
pnpm install --frozen-lockfile
pnpm db:generate

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="$BACKUP_ROOT/$STAMP"
mkdir -p "$BACKUP"

echo "==> backing up the current build to $BACKUP"
for dir in "${DIRS[@]}"; do
  if [[ -d "$dir" ]]; then
    mkdir -p "$BACKUP/$(dirname "$dir")"
    cp -R "$dir" "$BACKUP/$dir"
  fi
done

echo "==> overlaying the artifact"
for dir in "${DIRS[@]}"; do
  rm -rf "$dir"
  mkdir -p "$(dirname "$dir")"
  cp -R "$ARTIFACT_DIR/$dir" "$dir"
done

echo "==> applying migrations and reference data"
pnpm db:deploy
pnpm db:seed
pnpm db:check

echo "==> reloading PM2"
pm2 startOrReload "$PM2_CONFIG" --update-env
pm2 save

echo "==> waiting for $HEALTH_URL"
for _ in $(seq 1 30); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "release $STAMP is healthy"
    exit 0
  fi
  sleep 1
done

echo "health check failed; restoring the previous build from $BACKUP" >&2
for dir in "${DIRS[@]}"; do
  rm -rf "$dir"
  if [[ -d "$BACKUP/$dir" ]]; then
    cp -R "$BACKUP/$dir" "$dir"
  fi
done
pm2 startOrReload "$PM2_CONFIG" --update-env
pm2 save
echo "restored $BACKUP; migrations were not rolled back (they are forward-only)" >&2
exit 1
