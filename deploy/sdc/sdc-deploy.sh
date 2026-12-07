#!/usr/bin/env bash
# =============================================================================
# CRM for HRMS - SDC release deployment
#
#   bash sdc-deploy.sh --bundle FILE [options]
#
# Modes (combine as needed):
#   (default)               code-only release; refuses if migrations are pending
#   --migrate               verified pg_dump, then apply pending migrations
#   --seed-rbac             verified pg_dump, then run the idempotent RBAC seeder
#   --stage-only            stage + verify the release only (no downtime); run
#                           again later without --stage-only to activate it
#
# Dependencies:
#   --deps online           npm ci from registry.npmjs.org (default)
#   --deps offline --npm-cache FILE
#                           npm ci --offline from a cache built on Windows
#
# SLA backfill review (only flags old tickets for manual review, see guidebook):
#   --sla-backfill-review ask|yes|no      (default: ask)
#
# The first run on a host that still uses /opt/crm-hrms/{server,client} performs
# the one-time cutover automatically (systemd unit, SLA worker unit, Nginx root).
# Run sdc-setup-once.sh before the first deployment.
#
# Run as hrmsweb (sudo is used where root is required).
# =============================================================================
set -Eeuo pipefail
umask 027

# ----------------------------------------------------------------- constants
SVC_USER="hrmsweb"
APP_ROOT="/opt/crm-hrms"
RELEASES="$APP_ROOT/releases"
CURRENT="$APP_ROOT/current"
LEGACY_SERVER="$APP_ROOT/server"
STATE_FILE="$APP_ROOT/.deploy-state"
DEPLOY_LOG="$APP_ROOT/deployments.log"
ENV_FILE="/etc/crm-hrms/crm-for-hrms.env"
API_UNIT="crm-for-hrms.service"
SLA_UNIT="crm-for-hrms-sla-worker.service"
UNIT_DIR="/etc/systemd/system"
NGINX_CONF="/etc/nginx/nginx.conf"
LEGACY_ROOT_LINE='root /opt/crm-hrms/client;'
NEW_ROOT_LINE='root /opt/crm-hrms/current/client;'
LEGACY_ROOT_RE='^[[:space:]]*root[[:space:]]+/opt/crm-hrms/client;'
NEW_ROOT_RE='^[[:space:]]*root[[:space:]]+/opt/crm-hrms/current/client;'
HOST_HEADER="gad-hrms-grievance-webapp.bsdc.gov.in"
BACKUP_ROOT="/var/backups/crm-hrms"
JOB_LOG_DIR="/var/log/crm-hrms/jobs"
NODE_MAJOR_REQUIRED="22"
STAMP="$(date +%Y%m%d-%H%M%S)"

# ----------------------------------------------------------------- arguments
BUNDLE=""; DEPS="online"; NPM_CACHE=""; MIGRATE=0; SEED=0; STAGE_ONLY=0; BACKFILL="ask"

usage() { sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle) BUNDLE="${2:-}"; shift 2 ;;
    --deps) DEPS="${2:-}"; shift 2 ;;
    --npm-cache) NPM_CACHE="${2:-}"; shift 2 ;;
    --migrate) MIGRATE=1; shift ;;
    --seed-rbac) SEED=1; shift ;;
    --stage-only) STAGE_ONLY=1; shift ;;
    --sla-backfill-review) BACKFILL="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

# ----------------------------------------------------------------- helpers
STOPPED=0; ACTIVATED=0; DB_CHANGED=0; FIRST=0; RECOVERING=0
PREV=""; DB_BACKUP=""; CUTOVER_BACKUP=""; SLA_WAS_ACTIVE=0; PGPASSFILE_TMP=""

step() { printf '\n==[%s]== %s\n' "$(date +%H:%M:%S)" "$*"; }
info() { echo "  $*"; }

cleanup() { [[ -n "$PGPASSFILE_TMP" ]] && rm -f "$PGPASSFILE_TMP"; return 0; }
trap cleanup EXIT

recover() {
  [[ "$RECOVERING" -eq 1 ]] && return 0
  RECOVERING=1
  set +e
  echo >&2
  echo "!!!!!!!!!!!!!!!!!!!!!!!! RECOVERY !!!!!!!!!!!!!!!!!!!!!!!!" >&2
  if [[ "$ACTIVATED" -eq 1 ]]; then
    if [[ "$FIRST" -eq 1 ]]; then
      echo "Restoring the legacy layout (unit file + Nginx root) ..." >&2
      sudo systemctl stop "$SLA_UNIT" "$API_UNIT"
      sudo systemctl disable "$SLA_UNIT" 2>/dev/null
      sudo rm -f "$UNIT_DIR/$SLA_UNIT"
      sudo cp -a "$CUTOVER_BACKUP/crm-for-hrms.service" "$UNIT_DIR/$API_UNIT"
      sudo cp -a "$CUTOVER_BACKUP/nginx.conf" "$NGINX_CONF"
      sudo rm -f "$CURRENT"
      sudo systemctl daemon-reload
      sudo nginx -t && sudo systemctl reload nginx
      sudo systemctl start "$API_UNIT"
    else
      echo "Switching $CURRENT back to $PREV ..." >&2
      sudo ln -sfn "$PREV" "$APP_ROOT/.current.rollback"
      sudo mv -Tf "$APP_ROOT/.current.rollback" "$CURRENT"
      if [[ -n "${UNIT_BACKUP:-}" ]]; then
        for u in "$API_UNIT" "$SLA_UNIT"; do
          sudo test -f "$UNIT_BACKUP/$u" && sudo cp -a "$UNIT_BACKUP/$u" "$UNIT_DIR/$u"
        done
        sudo systemctl daemon-reload
      fi
      sudo systemctl restart "$API_UNIT"
      [[ "$SLA_WAS_ACTIVE" -eq 1 ]] && sudo systemctl start "$SLA_UNIT"
    fi
  elif [[ "$STOPPED" -eq 1 ]]; then
    echo "Release was not activated. Restarting the previous application ..." >&2
    sudo systemctl start "$API_UNIT"
    [[ "$SLA_WAS_ACTIVE" -eq 1 ]] && sudo systemctl start "$SLA_UNIT"
  fi
  if [[ "$STOPPED" -eq 1 ]]; then
    for i in $(seq 1 30); do
      curl -fsS --max-time 3 http://127.0.0.1:5000/api/v1/health >/dev/null 2>&1 && { echo "Previous application is healthy again." >&2; break; }
      sleep 2
    done
  fi
  if [[ "$DB_CHANGED" -eq 1 ]]; then
    echo "WARNING: database changes were applied and are NOT reverted automatically." >&2
    echo "         Verified backup: $DB_BACKUP" >&2
    echo "         Restoring it requires an approved decision (guidebook section 9.3)." >&2
  fi
  record "FAILED"
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!" >&2
}

die() {
  echo "ERROR: $*" >&2
  # Inside a subshell / command substitution: let the parent shell recover.
  [[ "$BASHPID" == "$$" ]] || exit 1
  recover
  exit 1
}
trap 'die "command failed at line $LINENO: $BASH_COMMAND"' ERR

record() {
  local result="$1"
  printf '%s release=%s commit=%s prev=%s migrate=%s seed=%s deps=%s db_backup=%s result=%s\n' \
    "$(date -Is)" "${RID:-?}" "${COMMIT:-?}" "${PREV:-?}" "$MIGRATE" "$SEED" "$DEPS" "${DB_BACKUP:-none}" "$result" \
    | sudo tee -a "$DEPLOY_LOG" >/dev/null 2>&1 || true
  sudo chmod 644 "$DEPLOY_LOG" 2>/dev/null || true   # no secrets; readable for ops
}

env_get() {
  awk -v k="$1" '
    index($0, k "=") == 1 {
      v = substr($0, length(k) + 2); sub(/\r$/, "", v)
      if (v ~ /^".*"$/ || v ~ /^\047.*\047$/) v = substr(v, 2, length(v) - 2)
      print v; exit
    }' "$ENV_FILE"
}

pg_q() {
  psql -X -q -A -t -v ON_ERROR_STOP=1 \
    -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "$1"
}

wait_http() {
  local url="$1" label="$2" host="${3:-}" tries="${4:-30}" code
  for ((i = 1; i <= tries; i++)); do
    if [[ -n "$host" ]]; then
      code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: $host" "$url" || true)"
    else
      code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$url" || true)"
    fi
    if [[ "$code" == "200" ]]; then info "PASS $label (HTTP 200, attempt $i)"; return 0; fi
    if ! systemctl is-active --quiet "$API_UNIT"; then
      sudo journalctl -u "$API_UNIT" -n 60 --no-pager >&2 || true
      die "$API_UNIT is not running while waiting for $label"
    fi
    sleep 2
  done
  sudo journalctl -u "$API_UNIT" -n 80 --no-pager >&2 || true
  die "$label did not return HTTP 200 (last: ${code:-none})"
}

confirm() {
  local phrase="$1" answer
  [[ -t 0 ]] || die "Interactive confirmation required (no TTY)."
  read -r -p "  Type '$phrase' to continue: " answer
  [[ "$answer" == "$phrase" ]] || { echo "Cancelled. Nothing was changed after this point."; trap - ERR; exit 3; }
}

# =============================================================================
step "0. Preconditions"
[[ "$(uname -s)" == "Linux" ]] || { echo "Run on the SDC Linux host."; exit 2; }
[[ "$(id -un)" == "$SVC_USER" ]] || { echo "Run as $SVC_USER."; exit 2; }
[[ -n "$BUNDLE" && -f "$BUNDLE" ]] || { echo "--bundle FILE is required."; usage; exit 2; }
[[ "$DEPS" == "online" || "$DEPS" == "offline" ]] || { echo "--deps must be online|offline"; exit 2; }
[[ "$DEPS" == "online" || -f "$NPM_CACHE" ]] || { echo "--deps offline needs --npm-cache FILE"; exit 2; }
[[ "$BACKFILL" =~ ^(ask|yes|no)$ ]] || { echo "--sla-backfill-review must be ask|yes|no"; exit 2; }
BUNDLE="$(readlink -f "$BUNDLE")"
[[ -n "$NPM_CACHE" ]] && NPM_CACHE="$(readlink -f "$NPM_CACHE")"

mkdir -p "$BACKUP_ROOT/logs" 2>/dev/null || true
RUN_LOG="$BACKUP_ROOT/logs/deploy-$STAMP.log"
[[ -w "$BACKUP_ROOT/logs" ]] || RUN_LOG="/tmp/crm-hrms-deploy-$STAMP.log"
exec > >(tee -a "$RUN_LOG") 2>&1
info "Run log: $RUN_LOG"

sudo -v || die "sudo authentication failed"
for t in node npm tar sha256sum curl psql pg_dump pg_restore nginx systemctl awk; do
  command -v "$t" >/dev/null || die "Required tool missing: $t"
done
[[ "$(node -p 'process.versions.node.split(".")[0]')" == "$NODE_MAJOR_REQUIRED" ]] || die "Node.js $NODE_MAJOR_REQUIRED.x required"
[[ -r "$ENV_FILE" ]] || die "$ENV_FILE missing/unreadable. Run sdc-setup-once.sh first."
info "Tools, Node $(node -v), env file: OK"

# ----------------------------------------------------------------- bundle
step "1. Verify release bundle"
BUNDLE_DIR="$(dirname "$BUNDLE")"; BUNDLE_NAME="$(basename "$BUNDLE")"
[[ -f "$BUNDLE_DIR/SHA256SUMS" ]] || die "SHA256SUMS not found next to the bundle"
( cd "$BUNDLE_DIR" && grep -E "  $BUNDLE_NAME\$" SHA256SUMS | sha256sum -c --strict - ) || die "Bundle checksum FAILED - re-upload"
if [[ "$DEPS" == "offline" ]]; then
  ( cd "$(dirname "$NPM_CACHE")" && grep -E "  $(basename "$NPM_CACHE")\$" SHA256SUMS | sha256sum -c --strict - ) \
    || die "npm cache checksum FAILED - re-upload"
fi
TOP="$(tar -tzf "$BUNDLE" | awk -F/ 'NR==1{print $1}')"   # awk reads all input: no SIGPIPE under pipefail
[[ "$TOP" =~ ^crm-for-hrms-[0-9]{8}-[0-9]{6}-[0-9a-f]{7,}$ ]] || die "Unexpected bundle layout: $TOP"
MANIFEST="$(tar -xzOf "$BUNDLE" "$TOP/RELEASE.json")"
mf() { node -e 'const m=JSON.parse(process.argv[1]);const v=process.argv[2].split(".").reduce((o,k)=>o?.[k],m);console.log(v??"")' "$MANIFEST" "$1"; }
RID="$(mf releaseId)"; COMMIT="$(mf commit)"; LOCK_SHA="$(mf lockSha256)"
[[ "crm-for-hrms-$RID" == "$TOP" ]] || die "Manifest releaseId does not match bundle"
[[ "$(mf testsPassed)" == "true" ]] || die "Manifest does not record passing tests"
REL="$RELEASES/$RID"
info "Release $RID  commit $COMMIT  branch $(mf branch)  built $(mf builtAtUtc)"

# ----------------------------------------------------------------- topology
step "2. Detect current topology"
if [[ -L "$CURRENT" ]]; then
  PREV="$(readlink -f "$CURRENT")"
  [[ -d "$PREV" ]] || die "$CURRENT points to a missing directory: $PREV"
  info "Versioned layout. Active release: $PREV"
elif [[ -e "$CURRENT" ]]; then
  die "$CURRENT exists but is not a symlink - fix manually"
else
  FIRST=1
  PREV="LEGACY:$LEGACY_SERVER"
  wd="$(systemctl show "$API_UNIT" -p WorkingDirectory --value)"
  [[ "$wd" == "$LEGACY_SERVER" ]] || die "Unexpected legacy WorkingDirectory: $wd"
  n="$(sudo grep -cE "$LEGACY_ROOT_RE" "$NGINX_CONF" || true)"
  [[ "$n" == "1" ]] || die "Expected exactly one '$LEGACY_ROOT_LINE' in $NGINX_CONF (found $n)"
  # Snapshot dirs are root-only: check via sudo, never with a shell glob.
  [[ -n "$(sudo find "$BACKUP_ROOT/app" -mindepth 2 -maxdepth 2 -path '*/legacy-*/.complete' 2>/dev/null)" ]] \
    || die "No complete legacy snapshot - run sdc-setup-once.sh first"
  info "LEGACY layout detected -> this run performs the ONE-TIME CUTOVER"
fi
[[ "$REL" != "$PREV" ]] || die "Release $RID is already active"
systemctl is-active --quiet "$SLA_UNIT" && SLA_WAS_ACTIVE=1 || true

# ----------------------------------------------------------------- env
step "3. Environment and storage checks"
for k in NODE_ENV PORT HOST DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD JWT_SECRET COOKIE_SECRET \
         CORS_ALLOWED_ORIGINS MIGRATION_DIRECTORY TICKET_ATTACHMENT_STORAGE_PATH REPORT_STORAGE_PATH LOG_DIRECTORY; do
  [[ -n "$(env_get "$k")" ]] || die "Env key missing/empty: $k"
done
[[ "$(env_get MIGRATION_DIRECTORY)" == "./migration" ]] || die "MIGRATION_DIRECTORY must be ./migration"
for k in TICKET_ATTACHMENT_STORAGE_PATH REPORT_STORAGE_PATH LOG_DIRECTORY; do
  d="$(env_get "$k")"
  [[ "$d" == /* ]] || die "$k must be an absolute path (got '$d')"
  [[ -d "$d" && -w "$d" ]] || die "$k directory not writable by $SVC_USER: $d"
done
for d in /var/log/crm-hrms/sla-worker "$JOB_LOG_DIR" "$BACKUP_ROOT/db"; do
  [[ -d "$d" && -w "$d" ]] || die "Not writable: $d (run sdc-setup-once.sh)"
done
DB_HOST="$(env_get DB_HOST)"; DB_PORT="$(env_get DB_PORT)"; DB_NAME="$(env_get DB_NAME)"; DB_USER="$(env_get DB_USER)"
PGPASSFILE_TMP="$(mktemp)"; chmod 600 "$PGPASSFILE_TMP"
# .pgpass format: escape backslash and colon (quoted forms behave the same on bash 5.1 and 5.2)
bs='\'; pw="$(env_get DB_PASSWORD)"; pw="${pw//"$bs"/"$bs$bs"}"; pw="${pw//:/"$bs:"}"
printf '%s:%s:%s:%s:%s\n' "$DB_HOST" "$DB_PORT" "$DB_NAME" "$DB_USER" "$pw" > "$PGPASSFILE_TMP"; unset pw
export PGPASSFILE="$PGPASSFILE_TMP" PGCONNECT_TIMEOUT=10
[[ "$(pg_q 'SELECT 1')" == "1" ]] || die "Database connection failed"
info "Env keys, storage paths, DB connectivity ($DB_USER@$DB_HOST/$DB_NAME): OK"
avail_mb="$(df -Pm "$APP_ROOT" | awk 'NR==2{print $4}')"
(( avail_mb > 2048 )) || die "Less than 2 GB free on $APP_ROOT"

# ----------------------------------------------------------------- stage
step "4. Stage release $REL"
BUNDLE_SHA="$(sha256sum "$BUNDLE" | cut -d' ' -f1)"
if [[ -d "$REL" ]]; then
  [[ -f "$REL/.staged-ok" && "$(cat "$REL/.staged-ok")" == "$BUNDLE_SHA" ]] \
    || die "$REL exists but was not staged from this bundle. Releases are immutable."
  info "Already staged from this bundle - reusing (no re-extract, no npm ci)."
else
  sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 755 "$REL"
  tar -xzf "$BUNDLE" -C "$REL" --strip-components=1 --no-same-owner
  find "$REL" -type d -exec chmod 755 {} +
  find "$REL" -type f -exec chmod 644 {} +
  chmod 750 "$REL/server"
  ln -s "$ENV_FILE" "$REL/server/.env"
  [[ "$(sha256sum "$REL/server/package-lock.json" | cut -d' ' -f1)" == "$LOCK_SHA" ]] || die "package-lock.json hash mismatch"

  info "Installing production dependencies ($DEPS) ..."
  if [[ "$DEPS" == "online" ]]; then
    ( cd "$REL/server" && npm ci --omit=dev --no-audit --no-fund )
  else
    CACHE_DIR="$(mktemp -d)"
    tar -xzf "$NPM_CACHE" -C "$CACHE_DIR"
    [[ "$(cat "$CACHE_DIR/npm-cache/LOCK_SHA256")" == "$LOCK_SHA" ]] \
      || { rm -rf "$CACHE_DIR"; die "npm cache was built for a different package-lock.json"; }
    ( cd "$REL/server" && npm ci --omit=dev --offline --no-audit --no-fund --cache "$CACHE_DIR/npm-cache" ) \
      || { rm -rf "$CACHE_DIR"; die "Offline install failed - the cache is missing packages (rebuild it)"; }
    rm -rf "$CACHE_DIR"
  fi
  echo "$BUNDLE_SHA" > "$REL/.staged-ok"
fi

for f in server/dist/app.cjs server/dist/data/Helvetica.afm server/dist/workers/slaWorker.cjs \
         server/dist/workers/slaReconciliation.cjs server/dist/workers/slaBackfill.cjs \
         server/dist-database/migrate.mjs server/dist-database/seed-rbac.mjs client/index.html \
         deploy/systemd/$API_UNIT deploy/systemd/$SLA_UNIT; do
  [[ -s "$REL/$f" ]] || die "Missing artifact: $REL/$f"
done
[[ -d "$REL/client/assets" && -d "$REL/server/node_modules/pg" ]] || die "client/assets or node_modules missing"
[[ "$(readlink -f "$REL/server/.env")" == "$ENV_FILE" ]] || die ".env symlink broken"
( cd "$REL/server" && node -e 'import("pg").then(()=>process.exit(0),e=>{console.error(e.message);process.exit(1)})' ) \
  || die "node_modules cannot load 'pg'"
sudo -u nginx test -r "$REL/client/index.html" || die "nginx user cannot read $REL/client/index.html"
info "Artifacts, .env link, dependencies, nginx read access: OK"

# ----------------------------------------------------------------- migrations
step "5. Migration preflight (checksums vs schema_migrations)"
declare -A APPLIED=()
while IFS='|' read -r v sum; do [[ -n "$v" ]] && APPLIED["$v"]="$sum"; done \
  < <(pg_q "SELECT version || '|' || checksum FROM schema_migrations ORDER BY version::int")
PENDING=()
declare -A IN_RELEASE=()
for f in "$REL"/server/migration/*.sql; do
  b="$(basename "$f")"; v="${b%%_*}"; IN_RELEASE["$v"]=1
  sum="$(sha256sum "$f" | cut -d' ' -f1)"
  if [[ -n "${APPLIED[$v]:-}" ]]; then
    [[ "${APPLIED[$v]}" == "$sum" ]] || die "Applied migration $b was modified after it ran (checksum mismatch)"
  else
    PENDING+=("$b")
  fi
done
for v in "${!APPLIED[@]}"; do
  [[ -n "${IN_RELEASE[$v]:-}" ]] || die "Database has migration $v that this release does not contain (downgrade?)"
done
info "Applied: ${#APPLIED[@]}   Pending: ${#PENDING[@]}"
for p in "${PENDING[@]}"; do info "  pending: $p"; done
if (( ${#PENDING[@]} > 0 )) && [[ "$MIGRATE" -eq 0 ]]; then
  die "This release has pending migrations. Re-run with --migrate."
fi

sudo nginx -t >/dev/null 2>&1 || die "nginx -t fails BEFORE deployment - fix Nginx first"

if [[ "$STAGE_ONLY" -eq 1 ]]; then
  trap - ERR
  echo
  echo "STAGED AND VERIFIED: $REL"
  echo "Nothing running was changed. Activate in the window with the same command minus --stage-only."
  exit 0
fi

# ----------------------------------------------------------------- plan
step "6. Deployment plan"
cat <<PLAN
  Release        : $RID (commit $COMMIT)
  Replaces       : $PREV
  One-time cutover: $([[ $FIRST -eq 1 ]] && echo "YES (systemd unit, SLA worker unit, Nginx root)" || echo no)
  Migrations     : $([[ $MIGRATE -eq 1 ]] && echo "${#PENDING[@]} pending will be applied" || echo none)
  RBAC seeder    : $([[ $SEED -eq 1 ]] && echo yes || echo no)
  DB backup      : $([[ $MIGRATE -eq 1 || $SEED -eq 1 ]] && echo "yes, before any DB change" || echo "not needed")
  Downtime       : API + SLA worker stopped until health checks pass
PLAN
confirm "DEPLOY $RID"
if [[ "$MIGRATE" -eq 1 || "$SEED" -eq 1 ]]; then
  echo "  WARNING: production database $DB_NAME will be modified."
  confirm "APPLY DATABASE CHANGES"
fi

# ----------------------------------------------------------------- downtime
step "7. Stop application (maintenance window starts)"
STOPPED=1
[[ "$SLA_WAS_ACTIVE" -eq 1 ]] && sudo systemctl stop "$SLA_UNIT"
sudo systemctl stop "$API_UNIT"
info "Stopped at $(date +%H:%M:%S)"

if [[ "$MIGRATE" -eq 1 || "$SEED" -eq 1 ]]; then
  step "8. PostgreSQL backup (verified)"
  DB_BACKUP="$BACKUP_ROOT/db/${DB_NAME}-before-${RID}-${STAMP}.dump"
  pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
    --format=custom --no-owner --no-acl --file="$DB_BACKUP" || die "pg_dump failed - nothing changed"
  chmod 600 "$DB_BACKUP"
  [[ -s "$DB_BACKUP" ]] || die "Backup file is empty"
  pg_restore --list "$DB_BACKUP" >/dev/null || die "Backup archive is not readable"
  sha256sum "$DB_BACKUP" > "$DB_BACKUP.sha256"
  info "Backup: $DB_BACKUP ($(du -h "$DB_BACKUP" | cut -f1))"

  if [[ "$MIGRATE" -eq 1 && ${#PENDING[@]} -gt 0 ]]; then
    step "9. Apply migrations"
    DB_CHANGED=1
    ( cd "$REL/server" && LOG_DIRECTORY="$JOB_LOG_DIR" node dist-database/migrate.mjs ) \
      || die "Migration failed (each migration is atomic; earlier ones stay applied)"
    left="$(pg_q "SELECT count(*) FROM schema_migrations")"
    [[ "$left" -eq $(( ${#APPLIED[@]} + ${#PENDING[@]} )) ]] || die "schema_migrations count is $left after migrating"
    info "Migrations applied: ${#PENDING[@]}"
  fi
  if [[ "$SEED" -eq 1 ]]; then
    step "10. RBAC seeder (idempotent)"
    DB_CHANGED=1
    ( cd "$REL/server" && LOG_DIRECTORY="$JOB_LOG_DIR" node dist-database/seed-rbac.mjs ) || die "RBAC seeder failed"
    info "Seeder completed. Permissions: $(pg_q 'SELECT count(*) FROM permissions')  Roles: $(pg_q 'SELECT count(*) FROM roles')"
  fi
fi

# ----------------------------------------------------------------- cutover
if [[ "$FIRST" -eq 1 ]]; then
  step "11. One-time cutover: systemd + Nginx"
  CUTOVER_BACKUP="$BACKUP_ROOT/config/cutover-$STAMP"
  sudo install -d -o root -g root -m 700 "$CUTOVER_BACKUP"
  sudo cp -a "$UNIT_DIR/$API_UNIT" "$CUTOVER_BACKUP/crm-for-hrms.service"
  sudo cp -a "$NGINX_CONF" "$CUTOVER_BACKUP/nginx.conf"
  echo "$PREV" | sudo tee "$CUTOVER_BACKUP/previous" >/dev/null
  info "Config backup: $CUTOVER_BACKUP"
fi

step "12. Activate release (atomic symlink switch)"
ACTIVATED=1
sudo ln -sfn "$REL" "$APP_ROOT/.current.new"
sudo mv -Tf "$APP_ROOT/.current.new" "$CURRENT"
[[ "$(readlink -f "$CURRENT")" == "$REL" ]] || die "Symlink switch failed"

# Unit files are versioned with the release: install when new or changed.
UNIT_BACKUP="$BACKUP_ROOT/config/units-$STAMP"
sudo install -d -o root -g root -m 700 "$UNIT_BACKUP"
for u in "$API_UNIT" "$SLA_UNIT"; do
  sudo test -f "$UNIT_DIR/$u" && sudo cp -a "$UNIT_DIR/$u" "$UNIT_BACKUP/$u"
done
for u in "$API_UNIT" "$SLA_UNIT"; do
  if ! sudo cmp -s "$REL/deploy/systemd/$u" "$UNIT_DIR/$u" 2>/dev/null; then
    sudo diff -u "$UNIT_DIR/$u" "$REL/deploy/systemd/$u" 2>/dev/null | sed 's/^/    /' || true
    sudo install -o root -g root -m 644 "$REL/deploy/systemd/$u" "$UNIT_DIR/$u"
    info "Installed unit: $u"
  fi
done
sudo systemctl daemon-reload
sudo systemctl enable "$API_UNIT" "$SLA_UNIT" >/dev/null 2>&1
[[ "$(systemctl show "$API_UNIT" -p WorkingDirectory --value)" == "$CURRENT/server" ]] || die "API unit WorkingDirectory not updated"

if [[ "$FIRST" -eq 1 ]]; then
  sudo sed -i "s#^\([[:space:]]*\)${LEGACY_ROOT_LINE}#\1${NEW_ROOT_LINE}#" "$NGINX_CONF"
  [[ "$(sudo grep -cE "$NEW_ROOT_RE" "$NGINX_CONF" || true)" == "1" ]] || die "Nginx root not updated"
  [[ "$(sudo grep -cE "$LEGACY_ROOT_RE" "$NGINX_CONF" || true)" == "0" ]] || die "Legacy Nginx root still present"
  sudo nginx -t || die "nginx -t failed after root change"
fi

step "13. Start services and health checks"
sudo systemctl start "$API_UNIT"
wait_http "http://127.0.0.1:5000/api/v1/health" "API health (direct)"
wait_http "http://127.0.0.1:5000/api/v1/health/ready" "API readiness (direct, DB)"
sudo systemctl start "$SLA_UNIT"
sleep 5
systemctl is-active --quiet "$SLA_UNIT" || { sudo journalctl -u "$SLA_UNIT" -n 60 --no-pager; die "SLA worker failed to start"; }
info "PASS SLA worker active"
[[ "$FIRST" -eq 1 ]] && sudo systemctl reload nginx
wait_http "http://127.0.0.1/" "Frontend via Nginx" "$HOST_HEADER" 10
wait_http "http://127.0.0.1/login" "SPA route via Nginx" "$HOST_HEADER" 5
wait_http "http://127.0.0.1/api/v1/health/ready" "API via Nginx" "$HOST_HEADER" 10
asset="$(grep -m1 -oE '/assets/[^"]+.js' "$REL/client/index.html" || true)"
[[ -n "$asset" ]] && wait_http "http://127.0.0.1$asset" "JS asset via Nginx" "$HOST_HEADER" 5
STOPPED=0
info "Maintenance window ends at $(date +%H:%M:%S)"

# Success: from here on, failures must not roll back.
trap - ERR
set +e

# ----------------------------------------------------------------- state
KEEP_CUTOVER="${CUTOVER_BACKUP:-$(sudo sed -n 's/^cutover_backup=//p' "$STATE_FILE" 2>/dev/null || true)}"
sudo tee "$STATE_FILE" >/dev/null <<STATE
current=$REL
previous=$PREV
cutover_backup=$KEEP_CUTOVER
db_backup=${DB_BACKUP:-}
deployed_at=$(date -Is)
STATE
sudo chmod 644 "$STATE_FILE"   # no secrets; readable by rollback/ops
date -Is > "$REL/.activated"
record "SUCCESS"

# ----------------------------------------------------------------- backfill
run_backfill=0
case "$BACKFILL" in
  yes) run_backfill=1 ;;
  ask)
    if [[ -t 0 ]]; then
      echo
      echo "SLA backfill REVIEW scan: queues every ticket without an SLA runtime for MANUAL REVIEW."
      echo "It does NOT start SLA clocks for old tickets (the code forbids that on purpose)."
      read -r -p "  Run the review scan now? [y/N] " a
      [[ "$a" =~ ^[Yy]$ ]] && run_backfill=1
    fi ;;
esac
if [[ "$run_backfill" -eq 1 ]]; then
  step "14. SLA backfill review scan (dry-run only)"
  ( cd "$CURRENT/server" && SLA_BACKFILL_DRY_RUN=true LOG_DIRECTORY="$JOB_LOG_DIR" node dist/workers/slaBackfill.cjs ) \
    && pg_q "SELECT work_type || ' ' || status || ' ' || count(*) FROM sla_work_items GROUP BY work_type, status ORDER BY 1" | sed 's/^/  /' \
    || echo "  WARNING: backfill review scan failed (application is unaffected). See $JOB_LOG_DIR."
fi

# ----------------------------------------------------------------- summary
step "DEPLOYMENT SUCCESSFUL"
cat <<DONE
  Active release : $(readlink -f "$CURRENT")
  Previous       : $PREV
  DB backup      : ${DB_BACKUP:-none}
  Run log        : $RUN_LOG
  Rollback       : bash $REL/deploy/sdc-rollback.sh --to-previous
  Next           : browser acceptance checklist (guidebook section 8)
DONE
