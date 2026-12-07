#!/usr/bin/env bash
# =============================================================================
# CRM for HRMS - SDC application rollback (code + frontend; NEVER the database)
#
#   bash sdc-rollback.sh --list               show releases and the active one
#   bash sdc-rollback.sh --to-previous        switch to the release recorded as previous
#   bash sdc-rollback.sh --to <RELEASE_ID>    switch to a specific staged release
#   bash sdc-rollback.sh --to-legacy          undo the one-time cutover (restore the
#                                             original unit + Nginx root, run /opt/crm-hrms/server)
#
# Database: migrations are NOT reversed. Old code must be compatible with the
# current schema (additive migrations usually are). See guidebook section 9.
# Run as hrmsweb.
# =============================================================================
set -Eeuo pipefail

APP_ROOT="/opt/crm-hrms"
RELEASES="$APP_ROOT/releases"
CURRENT="$APP_ROOT/current"
STATE_FILE="$APP_ROOT/.deploy-state"
API_UNIT="crm-for-hrms.service"
SLA_UNIT="crm-for-hrms-sla-worker.service"
UNIT_DIR="/etc/systemd/system"
NGINX_CONF="/etc/nginx/nginx.conf"
HOST_HEADER="gad-hrms-grievance-webapp.bsdc.gov.in"

die() { echo "ERROR: $*" >&2; exit 1; }
state() { sudo sed -n "s/^$1=//p" "$STATE_FILE" 2>/dev/null | awk 'NR==1'; }

health() {
  for i in $(seq 1 30); do
    if curl -fsS --max-time 5 http://127.0.0.1:5000/api/v1/health/ready >/dev/null 2>&1 &&
       curl -fsS --max-time 5 -H "Host: $HOST_HEADER" http://127.0.0.1/ >/dev/null 2>&1; then
      echo "PASS: API ready and frontend served (attempt $i)"; return 0
    fi
    sleep 2
  done
  sudo journalctl -u "$API_UNIT" -n 80 --no-pager
  die "Health checks failed after rollback - investigate immediately"
}

confirm() {
  local answer
  read -r -p "Type 'ROLLBACK' to continue: " answer
  [[ "$answer" == "ROLLBACK" ]] || { echo "Cancelled."; exit 3; }
}

switch_to() {
  local target="$1"
  [[ -d "$target" && -s "$target/server/dist/app.cjs" && -s "$target/client/index.html" ]] || die "Not a valid release: $target"
  [[ -f "$target/.staged-ok" ]] || die "Release was never fully staged: $target"
  [[ "$(readlink -f "$target/server/.env")" == "/etc/crm-hrms/crm-for-hrms.env" ]] || die ".env link broken in $target"
  local active; active="$(readlink -f "$CURRENT")"
  [[ "$target" != "$active" ]] || die "$target is already active"
  echo "Active : $active"
  echo "Target : $target"
  confirm
  sudo systemctl stop "$SLA_UNIT" "$API_UNIT" || true
  sudo ln -sfn "$target" "$APP_ROOT/.current.rollback"
  sudo mv -Tf "$APP_ROOT/.current.rollback" "$CURRENT"
  sudo systemctl start "$API_UNIT"
  health
  sudo systemctl start "$SLA_UNIT" || echo "WARNING: SLA worker did not start (check journal)"
  sudo sed -i "s#^current=.*#current=$target#; s#^previous=.*#previous=$active#" "$STATE_FILE"
  printf '%s ROLLBACK from=%s to=%s by=%s\n' "$(date -Is)" "$active" "$target" "$(id -un)" | sudo tee -a "$APP_ROOT/deployments.log" >/dev/null
  echo "Rolled back to $target. Database unchanged."
}

[[ "$(id -un)" == "hrmsweb" ]] || die "Run as hrmsweb"
case "${1:-}" in
  --list)
    echo "Active: $(readlink -f "$CURRENT" 2>/dev/null || echo 'LEGACY (no current symlink)')"
    echo "State file:"; sudo sed 's/^/  /' "$STATE_FILE" 2>/dev/null || echo "  (none)"
    echo "Releases:"
    for d in "$RELEASES"/*/; do
      d="${d%/}"; [[ -f "$d/.staged-ok" ]] || continue
      printf '  %-32s activated=%s\n' "$(basename "$d")" "$(cat "$d/.activated" 2>/dev/null || echo never)"
    done ;;
  --to)
    [[ -n "${2:-}" ]] || die "--to needs a release id"
    sudo -v; switch_to "$RELEASES/$2" ;;
  --to-previous)
    prev="$(state previous)"
    [[ -n "$prev" ]] || die "No previous release recorded"
    [[ "$prev" == LEGACY:* ]] && die "Previous is the legacy layout - use --to-legacy"
    sudo -v; switch_to "$prev" ;;
  --to-legacy)
    backup="$(state cutover_backup)"
    [[ -n "$backup" ]] && sudo test -f "$backup/crm-for-hrms.service" && sudo test -f "$backup/nginx.conf" \
      || die "Cutover backup not found in $STATE_FILE"
    sudo -v
    echo "Restores: $backup/crm-for-hrms.service and $backup/nginx.conf; runs /opt/crm-hrms/server again."
    echo "NOTE: the legacy build predates reports/SLA; it ignores the new tables."
    confirm
    sudo systemctl stop "$SLA_UNIT" "$API_UNIT" || true
    sudo systemctl disable "$SLA_UNIT" || true
    sudo cp -a "$backup/crm-for-hrms.service" "$UNIT_DIR/$API_UNIT"
    sudo cp -a "$backup/nginx.conf" "$NGINX_CONF"
    sudo systemctl daemon-reload
    sudo nginx -t
    sudo systemctl reload nginx
    # Remove 'current' so the next sdc-deploy.sh run performs the cutover again.
    [[ -L "$CURRENT" ]] && sudo mv -T "$CURRENT" "$APP_ROOT/current.disabled-$(date +%Y%m%d-%H%M%S)"
    sudo systemctl start "$API_UNIT"
    health
    printf '%s ROLLBACK to=LEGACY by=%s\n' "$(date -Is)" "$(id -un)" | sudo tee -a "$APP_ROOT/deployments.log" >/dev/null
    echo "Legacy layout restored. Database unchanged. Next sdc-deploy.sh run will redo the cutover." ;;
  *) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
