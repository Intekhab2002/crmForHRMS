#!/usr/bin/env bash
# CRM for HRMS - validated WSL release deployment
# Environment boundary: Windows builds static/bundled artifacts; WSL installs
# Linux runtime dependencies only inside immutable /opt release directories.
# Never install/build client dependencies from /mnt/d source in this script.
# Run from WSL Ubuntu: bash /mnt/d/Projects/crmForHRMS/deploy-crm-for-hrms-wsl.sh
set -Eeuo pipefail

[[ "$(uname -s)" == "Linux" ]] || { echo "ERROR: This deployment script must run inside WSL/Linux, not Windows local shell." >&2; exit 2; }

BASE="/opt/crm-for-hrms"
SOURCE="/mnt/d/Projects/crmForHRMS"
FRONTEND_ROOT="/var/www/crm-for-hrms"
API_UNIT="crm-for-hrms.service"
SLA_UNIT="crm-for-hrms-sla-worker.service"
ENV_FILE="/etc/crm-for-hrms/crm-for-hrms.env"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
RELEASE="$BASE/releases/$STAMP"
CURRENT_LINK="$BASE/current"
NEXT_LINK="$BASE/current.next.$STAMP"
OLD_RELEASE=""
ACTIVATED=0
FRONTEND_BACKUP="$BASE/backups/frontend-before-$STAMP.tar.gz"
RUN_MIGRATIONS=0
RUN_RBAC_SEED=0

usage() {
  cat <<'USAGE'
Usage:
  bash deploy-crm-for-hrms-wsl.sh                  # application-only release
  bash deploy-crm-for-hrms-wsl.sh --migrate        # backup DB, migrate, deploy
  bash deploy-crm-for-hrms-wsl.sh --migrate --seed-rbac
                                                   # backup DB, migrate, seed RBAC, deploy

Database changes are opt-in. The script requires an interactive confirmation.
USAGE
}

for arg in "$@"; do
  case "$arg" in
    --migrate) RUN_MIGRATIONS=1 ;;
    --seed-rbac) RUN_RBAC_SEED=1 ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ "$RUN_RBAC_SEED" -eq 1 && "$RUN_MIGRATIONS" -ne 1 ]]; then
  echo "ERROR: --seed-rbac requires --migrate so it is covered by the DB backup." >&2
  exit 2
fi

if [[ "$RUN_MIGRATIONS" -eq 1 ]]; then
  [[ -t 0 ]] || { echo "ERROR: Database release requires an interactive terminal approval." >&2; exit 2; }
  echo "WARNING: This will modify the production database. A verified backup will be created first."
  read -r -p "Type APPLY DATABASE CHANGES to continue: " approval
  [[ "$approval" == "APPLY DATABASE CHANGES" ]] || { echo "Cancelled."; exit 2; }
  command -v pg_dump >/dev/null || { echo "ERROR: pg_dump is required for --migrate." >&2; exit 2; }
  command -v pg_restore >/dev/null || { echo "ERROR: pg_restore is required for --migrate." >&2; exit 2; }
fi

OLD_RELEASE="$(readlink -f "$CURRENT_LINK" || true)"

fail() {
  echo "ERROR: $*" >&2
  if [[ "${ACTIVATED:-0}" -eq 1 ]] && declare -F rollback >/dev/null; then
    rollback 1
  fi
  exit 1
}
need_file() { [[ -s "$1" ]] || fail "Required file missing/empty: $1"; }

echo "== Preflight: source build artifacts =="
[[ -d "$OLD_RELEASE" ]] || fail "Current release symlink is invalid: $CURRENT_LINK"
[[ -d "$SOURCE/server" && -d "$SOURCE/client" ]] || fail "Repository source path not found: $SOURCE"

need_file "$SOURCE/server/dist/app.cjs"
need_file "$SOURCE/server/dist/data/Helvetica.afm"
need_file "$SOURCE/server/dist/workers/slaWorker.cjs"
need_file "$SOURCE/server/dist/workers/slaReconciliation.cjs"
need_file "$SOURCE/server/dist/workers/slaBackfill.cjs"
need_file "$SOURCE/server/dist-database/migrate.mjs"
need_file "$SOURCE/server/dist-database/seed-rbac.mjs"
need_file "$SOURCE/client/dist/index.html"
[[ -d "$SOURCE/client/dist/assets" ]] || fail "Frontend dist/assets directory is missing"
[[ -f "$ENV_FILE" ]] || fail "Production EnvironmentFile not found: $ENV_FILE"

# Reject a frontend build that predates the current source commit, when Git is available.
if command -v git >/dev/null 2>&1 && git -C "$SOURCE" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  SOURCE_COMMIT="$(git -C "$SOURCE" rev-parse HEAD)"
  # Deployment must use a committed source tree and a marker generated only
  # after the automated production build script completes successfully.
  if [[ -n "$(git -C "$SOURCE" status --porcelain)" ]]; then
    fail "Source working tree is dirty. Commit/stash changes and run the production build script before deployment."
  fi
  need_file "$SOURCE/client/dist/deployment-build.json"
  BUILT_COMMIT="$(grep -oE '"commit"[[:space:]]*:[[:space:]]*"[0-9a-f]+"' "$SOURCE/client/dist/deployment-build.json" | head -1 | cut -d '"' -f4 || true)"
  [[ -n "$BUILT_COMMIT" && "$BUILT_COMMIT" == "$SOURCE_COMMIT" ]] ||
    fail "Build marker does not match current Git HEAD. Run build-crm-for-hrms-production.ps1 and verify every step succeeds."
  grep -q '"frontendBuild"[[:space:]]*:[[:space:]]*"passed"' "$SOURCE/client/dist/deployment-build.json" ||
    fail "Frontend build marker does not report success. Do not deploy."
  grep -q '"buildPlatform"[[:space:]]*:[[:space:]]*"windows-x64"' "$SOURCE/client/dist/deployment-build.json" ||
    fail "Build marker is not from the approved Windows production build. Run the separated Windows build script."
fi

echo "== Stage immutable release: $RELEASE =="
sudo install -d -m 750 -o intekhab -g intekhab "$RELEASE"
sudo cp "$SOURCE/server/package.json" "$RELEASE/"
sudo cp "$SOURCE/server/package-lock.json" "$RELEASE/"
sudo cp -a "$SOURCE/server/dist" "$RELEASE/"
sudo cp -a "$SOURCE/server/dist-database" "$RELEASE/"
sudo cp -a "$SOURCE/server/migration" "$RELEASE/"
sudo install -d -m 750 -o intekhab -g intekhab "$RELEASE/client"
sudo cp -a "$SOURCE/client/dist/." "$RELEASE/client/"
sudo chown -R intekhab:intekhab "$RELEASE"

need_file "$RELEASE/dist/app.cjs"
need_file "$RELEASE/dist/data/Helvetica.afm"
need_file "$RELEASE/dist/workers/slaWorker.cjs"
need_file "$RELEASE/dist/workers/slaReconciliation.cjs"
need_file "$RELEASE/dist/workers/slaBackfill.cjs"
need_file "$RELEASE/dist-database/migrate.mjs"
need_file "$RELEASE/dist-database/seed-rbac.mjs"
need_file "$RELEASE/client/index.html"
[[ -d "$RELEASE/client/assets" ]] || fail "Staged release has no client/assets"

echo "== Install Linux runtime dependencies for external database bundles =="
sudo -u intekhab npm ci --omit=dev --prefix "$RELEASE"
# Guard the environment boundary: dependencies in the release must resolve on Linux.
[[ "$(node -p process.platform)" == "linux" ]] || fail "Linux Node.js runtime not detected; refusing to stage WSL dependencies."

echo "== Verify deployment topology and persistent report storage =="
systemctl cat "$API_UNIT" >/dev/null || fail "API systemd unit not found"
sudo -u intekhab test -w /var/lib/crm-for-hrms/reports ||
  fail "Persistent report directory is not writable by intekhab"
systemctl is-enabled "$API_UNIT" >/dev/null || fail "API unit is not enabled"

HAS_SLA=0
if systemctl list-unit-files --type=service | grep -q "^${SLA_UNIT}[[:space:]]"; then
  systemctl cat "$SLA_UNIT" >/dev/null || fail "SLA unit listed but cannot be inspected"
  HAS_SLA=1
fi

echo "== Back up deployment state and current frontend =="
sudo install -d -m 750 -o intekhab -g intekhab "$BASE/backups"
{
  echo "deployment_timestamp=$STAMP"
  echo "previous_release=$OLD_RELEASE"
  echo "new_release=$RELEASE"
  echo "frontend_root=$FRONTEND_ROOT"
  echo "api_unit=$API_UNIT"
  echo "sla_worker_present=$HAS_SLA"
} | sudo tee "$BASE/backups/deployment-state-$STAMP.txt" >/dev/null
sudo tar -czf "$FRONTEND_BACKUP" -C /var/www crm-for-hrms

# Database changes are opt-in with --migrate; application-only deployments never mutate the DB.

rollback() {
  local rc=$?
  if [[ "${DB_CHANGE_STARTED:-0}" -eq 1 ]]; then
    echo "WARNING: Database changes were started. Code rollback does NOT reverse migrations/seeding." >&2
    echo "Database backup (if created): $BASE/backups/postgres/crm-for-hrms-$STAMP.dump" >&2
  fi
  if [[ "$ACTIVATED" -eq 1 ]]; then
    echo "Deployment failed after activation. Rolling back to $OLD_RELEASE ..." >&2
    if [[ -n "$OLD_RELEASE" && -d "$OLD_RELEASE" ]]; then
      sudo ln -s "$OLD_RELEASE" "$BASE/current.rollback.$STAMP"
      sudo mv -Tf "$BASE/current.rollback.$STAMP" "$CURRENT_LINK"
      if [[ "$HAS_SLA" -eq 1 ]]; then sudo systemctl restart "$SLA_UNIT" || true; fi
      sudo systemctl restart "$API_UNIT" || true
      if [[ -d "$OLD_RELEASE/client" ]]; then
        sudo rsync -a --delete "$OLD_RELEASE/client/" "$FRONTEND_ROOT/" || true
      else
        sudo tar -xzf "$FRONTEND_BACKUP" -C /var/www || true
      fi
      sudo chown -R www-data:www-data "$FRONTEND_ROOT" || true
      sudo nginx -t && sudo systemctl reload nginx || true
    fi
  fi
  exit "$rc"
}
trap rollback ERR

DB_CHANGE_STARTED=0
if [[ "$RUN_MIGRATIONS" -eq 1 ]]; then
  echo "== Create and verify PostgreSQL backup before database changes =="
  DB_BACKUP_DIR="$BASE/backups/postgres"
  DB_BACKUP="$DB_BACKUP_DIR/crm-for-hrms-$STAMP.dump"
  DB_BACKUP_HELPER="$DB_BACKUP_DIR/.pgdump-helper-$STAMP.sh"
  sudo install -d -m 700 -o root -g root "$DB_BACKUP_DIR"

  # systemd reads the protected EnvironmentFile; this helper never embeds DB credentials.
  sudo tee "$DB_BACKUP_HELPER" >/dev/null <<'PGDUMP_HELPER'
#!/usr/bin/env bash
set -Eeuo pipefail

: "${DB_HOST:?DB_HOST is missing from production EnvironmentFile}"
: "${DB_PORT:?DB_PORT is missing from production EnvironmentFile}"
: "${DB_NAME:?DB_NAME is missing from production EnvironmentFile}"
: "${DB_USER:?DB_USER is missing from production EnvironmentFile}"
: "${DB_PASSWORD:?DB_PASSWORD is missing from production EnvironmentFile}"
export PGPASSWORD="$DB_PASSWORD"
exec pg_dump --format=custom --no-owner --no-acl \
  --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" \
  --dbname="$DB_NAME" --file="$1"
PGDUMP_HELPER
  sudo chmod 700 "$DB_BACKUP_HELPER"

  if ! sudo systemd-run --wait --pipe --collect \
      --unit="crm-for-hrms-db-backup-$STAMP" \
      --property="EnvironmentFile=$ENV_FILE" \
      /usr/bin/bash "$DB_BACKUP_HELPER" "$DB_BACKUP"; then
    sudo rm -f "$DB_BACKUP_HELPER"
    fail "PostgreSQL backup failed; migrations were not started"
  fi
  sudo rm -f "$DB_BACKUP_HELPER"
  sudo chown root:root "$DB_BACKUP"
  sudo chmod 600 "$DB_BACKUP"
  sudo test -s "$DB_BACKUP" || fail "PostgreSQL backup file is empty"
  sudo pg_restore --list "$DB_BACKUP" >/dev/null || fail "PostgreSQL backup archive verification failed"
  echo "Verified DB backup: $DB_BACKUP"

  echo "== Run migrations from the exact staged release =="
  DB_CHANGE_STARTED=1
  sudo systemd-run --wait --pipe --collect \
    --unit="crm-for-hrms-db-migrate-$STAMP" \
    --property="User=intekhab" \
    --property="WorkingDirectory=$RELEASE" \
    --property="EnvironmentFile=$ENV_FILE" \
    /usr/bin/node "$RELEASE/dist-database/migrate.mjs" ||
      fail "Migration runner failed. Inspect its transient unit logs; DB may be partially changed. Backup: $DB_BACKUP"

  if [[ "$RUN_RBAC_SEED" -eq 1 ]]; then
    echo "== Run explicitly requested RBAC seeder =="
    sudo systemd-run --wait --pipe --collect \
      --unit="crm-for-hrms-rbac-seed-$STAMP" \
      --property="User=intekhab" \
      --property="WorkingDirectory=$RELEASE" \
      --property="EnvironmentFile=$ENV_FILE" \
      /usr/bin/node "$RELEASE/dist-database/seed-rbac.mjs" ||
        fail "RBAC seeder failed. Inspect its transient unit logs; database changes are not automatically reversed. Backup: $DB_BACKUP"
  fi
  echo "Database release steps completed. Backup retained at: $DB_BACKUP"
fi

echo "== Activate exact staged release =="
sudo ln -s "$RELEASE" "$NEXT_LINK"
sudo mv -Tf "$NEXT_LINK" "$CURRENT_LINK"
ACTIVATED=1

# Restart API first; worker unit's After= dependency is respected by systemd.
sudo systemctl restart "$API_UNIT"
if [[ "$HAS_SLA" -eq 1 ]]; then
  sudo systemctl restart "$SLA_UNIT"
fi

echo "== Deploy frontend from the SAME active release =="
ACTIVE_RELEASE="$(readlink -f "$CURRENT_LINK")"
[[ "$ACTIVE_RELEASE" == "$RELEASE" ]] || fail "Active symlink mismatch: expected $RELEASE, got $ACTIVE_RELEASE"
need_file "$ACTIVE_RELEASE/client/index.html"
sudo rsync -a --delete "$ACTIVE_RELEASE/client/" "$FRONTEND_ROOT/"
sudo chown -R www-data:www-data "$FRONTEND_ROOT"
sudo find "$FRONTEND_ROOT" -type d -exec chmod 755 {} \;
sudo find "$FRONTEND_ROOT" -type f -exec chmod 644 {} \;
sudo nginx -t
sudo systemctl reload nginx

echo "== Smoke tests =="

# A systemd restart can complete before Node binds port 5000. Retry the
# proxied endpoint for a bounded period instead of rolling back on one 502.
wait_for_http() {
  local url="$1"
  local label="$2"
  local attempts=15
  local delay=2
  local attempt code

  for ((attempt = 1; attempt <= attempts; attempt++)); do
    if ! systemctl is-active --quiet "$API_UNIT"; then
      echo "API service is not active while waiting for $label." >&2
      sudo journalctl -u "$API_UNIT" -n 60 --no-pager >&2 || true
      fail "API service stopped during smoke test"
    fi

    code="$(curl --silent --output /dev/null --write-out '%{http_code}' \
      --max-time 5 "$url" 2>/dev/null || true)"

    if [[ "$code" == "200" ]]; then
      echo "PASS: $label (HTTP 200, attempt $attempt/$attempts)"
      return 0
    fi

    echo "Waiting for $label: HTTP ${code:-no response}, attempt $attempt/$attempts"
    sleep "$delay"
  done

  echo "Smoke test failed for $label after $((attempts * delay)) seconds." >&2
  sudo journalctl -u "$API_UNIT" -n 100 --no-pager >&2 || true
  sudo tail -n 80 /var/log/nginx/error.log >&2 || true
  fail "$label did not become healthy"
}

systemctl is-active --quiet "$API_UNIT" || fail "API service is not active"
if [[ "$HAS_SLA" -eq 1 ]]; then
  systemctl is-active --quiet "$SLA_UNIT" || fail "SLA worker service is not active"
fi

wait_for_http "http://127.0.0.1/api/v1/health" "API health"
wait_for_http "http://127.0.0.1/api/v1/health/ready" "API readiness"

frontend_ok=0
for attempt in {1..5}; do
  if curl --fail --silent --show-error --max-time 5 -I http://127.0.0.1/ >/dev/null; then
    frontend_ok=1
    break
  fi
  sleep 1
done
[[ "$frontend_ok" -eq 1 ]] || fail "Frontend smoke test failed"
need_file "$FRONTEND_ROOT/index.html"

echo "== Deployment verified =="
echo "Previous release: $OLD_RELEASE"
echo "Active release:  $(readlink -f "$CURRENT_LINK")"
echo "Frontend index:  $FRONTEND_ROOT/index.html"
echo "Release ID:      $STAMP"
echo "Keep previous release and backups until acceptance is complete."
trap - ERR
