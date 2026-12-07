#!/usr/bin/env bash
# =============================================================================
# CRM for HRMS - SDC one-time preparation (NO DOWNTIME, idempotent)
#
# Prepares the host for versioned releases WITHOUT touching the running app:
#   * canonical env file  /etc/crm-hrms/crm-for-hrms.env  (copied from the live
#     /opt/crm-hrms/server/.env, then REPORT_STORAGE_PATH / LOG_LEVEL / CORS set)
#   * persistent dirs     /var/lib/crm-hrms/reports, /var/log/crm-hrms/{sla-worker,jobs}
#   * backup dirs         /var/backups/crm-hrms/{db,app,config,logs}
#   * legacy snapshot     client, server (without node_modules), unit, nginx.conf
#   * locks down the stale /etc/crm-hrms/production.env (mode 600, not deleted)
#
# It does NOT change systemd, Nginx, /opt/crm-hrms/server/.env or the database.
# The live service keeps running on /opt/crm-hrms/server/.env (rollback path).
#
# Usage (as hrmsweb):  bash sdc-setup-once.sh
#        Re-running is safe; an existing canonical env file is never overwritten.
# =============================================================================
set -Eeuo pipefail
umask 027

SVC_USER="hrmsweb"
APP_ROOT="/opt/crm-hrms"
LEGACY_ENV="$APP_ROOT/server/.env"
ENV_DIR="/etc/crm-hrms"
ENV_FILE="$ENV_DIR/crm-for-hrms.env"
STALE_ENV="$ENV_DIR/production.env"
BACKUP_ROOT="/var/backups/crm-hrms"
STAMP="$(date +%Y%m%d-%H%M%S)"

# Desired production settings (decided 2026-12-07).
REPORT_STORAGE_PATH_VALUE="/var/lib/crm-hrms/reports"
LOG_LEVEL_VALUE="info"
CORS_VALUE="http://hrms-grievance.bihar.gov.in,https://hrms-grievance.bihar.gov.in"

REQUIRED_KEYS=(NODE_ENV PORT HOST DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD JWT_SECRET
  COOKIE_SECRET CORS_ALLOWED_ORIGINS LOG_DIRECTORY TICKET_ATTACHMENT_STORAGE_PATH
  REPORT_STORAGE_PATH MIGRATION_DIRECTORY SEED_DEVELOPER_USERNAME SEED_DEVELOPER_EMAIL
  SEED_DEVELOPER_PASSWORD)

die() { echo "ERROR: $*" >&2; exit 1; }
step() { printf '\n== %s ==\n' "$*"; }

[[ "$(uname -s)" == "Linux" ]] || die "Run on the SDC Linux host."
[[ "$(id -un)" == "$SVC_USER" ]] || die "Run as $SVC_USER (it has sudo)."
sudo -v || die "sudo authentication failed."

# ---------------------------------------------------------------------------
step "1. Persistent, log and backup directories"
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 750 /var/lib/crm-hrms
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 750 /var/lib/crm-hrms/ticket-attachments
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 750 /var/lib/crm-hrms/reports
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 750 /var/log/crm-hrms
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 750 /var/log/crm-hrms/sla-worker
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 750 /var/log/crm-hrms/jobs
sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 700 "$BACKUP_ROOT"
for d in db app config logs; do
  sudo install -d -o "$SVC_USER" -g "$SVC_USER" -m 700 "$BACKUP_ROOT/$d"
done
for d in /var/lib/crm-hrms/ticket-attachments /var/lib/crm-hrms/reports \
         /var/log/crm-hrms /var/log/crm-hrms/sla-worker /var/log/crm-hrms/jobs "$BACKUP_ROOT/db"; do
  test -w "$d" || die "$SVC_USER cannot write $d"
done
echo "OK: directories ready and writable by $SVC_USER"

# ---------------------------------------------------------------------------
step "2. Snapshot of the legacy deployment (rollback material)"
SNAP="$BACKUP_ROOT/app/legacy-$STAMP"
# Snapshot dirs are root-only (they contain a copy of .env). Globs would be
# expanded by hrmsweb's shell and see nothing, so always look inside via sudo.
# A snapshot counts only when its .complete marker exists (written last).
EXISTING="$(sudo find "$BACKUP_ROOT/app" -mindepth 2 -maxdepth 2 -path '*/legacy-*/.complete' -printf '%h\n' 2>/dev/null | sort | tail -1)"
if [[ -n "$EXISTING" ]]; then
  echo "Complete legacy snapshot already exists: $EXISTING (skipped)"
else
  INCOMPLETE="$(sudo find "$BACKUP_ROOT/app" -mindepth 1 -maxdepth 1 -type d -name 'legacy-*' 2>/dev/null || true)"
  [[ -n "$INCOMPLETE" ]] && echo "Ignoring incomplete snapshot(s) from an earlier failed run: $INCOMPLETE"
  sudo install -d -o root -g root -m 700 "$SNAP"
  sudo tar -czf "$SNAP/client.tar.gz" -C "$APP_ROOT" client
  sudo tar -czf "$SNAP/server.tar.gz" --exclude='server/node_modules' -C "$APP_ROOT" server
  sudo cp -a "$LEGACY_ENV" "$SNAP/server.env"
  sudo cp -a /etc/systemd/system/crm-for-hrms.service "$SNAP/crm-for-hrms.service"
  sudo cp -a /etc/nginx/nginx.conf "$SNAP/nginx.conf"
  sudo sha256sum "$LEGACY_ENV" /opt/crm-hrms/server/package-lock.json | sudo tee "$SNAP/SHA256SUMS" >/dev/null
  sudo find "$SNAP" -type f -exec chmod 600 {} +
  sudo tar -tzf "$SNAP/client.tar.gz" >/dev/null
  sudo tar -tzf "$SNAP/server.tar.gz" >/dev/null
  sudo test -s "$SNAP/server.env"
  sudo test -s "$SNAP/crm-for-hrms.service"
  sudo test -s "$SNAP/nginx.conf"
  sudo touch "$SNAP/.complete"
  echo "OK: legacy snapshot at $SNAP"
  sudo ls -l "$SNAP"
fi

# ---------------------------------------------------------------------------
step "3. Lock down stale env file from the August attempt"
if sudo test -f "$STALE_ENV"; then
  sudo chown root:root "$STALE_ENV"
  sudo chmod 600 "$STALE_ENV"
  echo "OK: $STALE_ENV is now root-only (kept, not deleted; remove after acceptance)."
fi

# ---------------------------------------------------------------------------
step "4. Canonical environment file $ENV_FILE"
sudo install -d -o root -g "$SVC_USER" -m 750 "$ENV_DIR"

if sudo test -f "$ENV_FILE"; then
  echo "Exists already - NOT overwritten. Verifying only."
else
  TMP="$(mktemp)"
  trap 'rm -f "$TMP"' EXIT
  sudo cat "$LEGACY_ENV" > "$TMP"

  # set_key KEY VALUE : replace the line if present, otherwise append.
  set_key() {
    local key="$1" value="$2" out
    out="$(mktemp)"
    awk -v k="$key" -v v="$value" '
      BEGIN { done = 0 }
      $0 ~ "^"k"=" { if (!done) { print k "=" v; done = 1 }; next }
      { print }
      END { if (!done) print k "=" v }' "$TMP" > "$out"
    mv "$out" "$TMP"
    echo "  set $key=$value"
  }
  set_key REPORT_STORAGE_PATH "$REPORT_STORAGE_PATH_VALUE"
  set_key LOG_LEVEL "$LOG_LEVEL_VALUE"
  set_key CORS_ALLOWED_ORIGINS "$CORS_VALUE"

  sudo install -o root -g "$SVC_USER" -m 640 "$TMP" "$ENV_FILE"
  rm -f "$TMP"
  echo "OK: created $ENV_FILE (root:$SVC_USER 640)"
fi

# ---------------------------------------------------------------------------
step "5. Verify canonical env (names only, never values of secrets)"
test -r "$ENV_FILE" || die "$SVC_USER cannot read $ENV_FILE"
grep -q $'\r' "$ENV_FILE" && die "$ENV_FILE contains CRLF line endings"
dups="$(awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{print $1}' "$ENV_FILE" | sort | uniq -d)"
[[ -z "$dups" ]] || die "Duplicate keys in $ENV_FILE: $dups"
missing=()
for k in "${REQUIRED_KEYS[@]}"; do
  grep -qE "^${k}=.+" "$ENV_FILE" || missing+=("$k")
done
[[ ${#missing[@]} -eq 0 ]] || die "Missing/empty keys in $ENV_FILE: ${missing[*]}"
echo "OK: all ${#REQUIRED_KEYS[@]} required keys present"
echo "Non-secret values:"
grep -E '^(NODE_ENV|HOST|PORT|DB_HOST|DB_PORT|DB_NAME|DB_USER|LOG_LEVEL|LOG_DIRECTORY|CORS_ALLOWED_ORIGINS|TICKET_ATTACHMENT_STORAGE_PATH|REPORT_STORAGE_PATH|MIGRATION_DIRECTORY)=' "$ENV_FILE" | sed 's/^/  /'
echo
echo "Keys that differ from the live .env (values hidden):"
diff <(sudo cat "$LEGACY_ENV" | sort) <(sort "$ENV_FILE") | grep -E '^[<>]' | sed -E 's/=.*//' | sort -u | sed 's/^/  /' || true

# ---------------------------------------------------------------------------
step "6. Read-only host checks"
sudo nginx -t
sudo grep -cE '^[[:space:]]*root[[:space:]]+/opt/crm-hrms/client;' /etc/nginx/nginx.conf | \
  { read -r n; [[ "$n" == "1" ]] && echo "OK: exactly one legacy Nginx root line" || die "Expected exactly 1 'root /opt/crm-hrms/client;' line, found $n"; }
systemctl is-active --quiet crm-for-hrms.service && echo "OK: live API still active (untouched)"
df -h /opt /var | sed 's/^/  /'

echo
echo "ONE-TIME PREPARATION COMPLETE. Nothing running was changed."
echo "Next: upload a release built by build-crm-for-hrms-sdc.ps1 and run sdc-deploy.sh."
