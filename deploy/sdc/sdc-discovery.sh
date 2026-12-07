#!/usr/bin/env bash
# =============================================================================
# CRM for HRMS - SDC server discovery (READ-ONLY)
#
# Purpose : Collect everything needed to write the SDC deployment guidebook
#           and scripts. Changes NOTHING on the server or database.
# Secrets : Never prints .env values except whitelisted non-secret keys.
#           DB password is read from .env into this process only and is
#           never echoed or written to the report.
# Usage   : bash sdc-discovery.sh            (as an admin user with sudo)
# Output  : /tmp/crm-hrms-discovery-<timestamp>.txt  (send this file back)
# =============================================================================
set -uo pipefail

APP_ROOT="${APP_ROOT:-/opt/crm-hrms}"
OLD_SERVER="$APP_ROOT/server"
ENV_FILE="${ENV_FILE:-$OLD_SERVER/.env}"
SERVICE="crm-for-hrms.service"
SVC_USER="hrmsweb"
HOSTNAME_FQDN="gad-hrms-grievance-webapp.bsdc.gov.in"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="/tmp/crm-hrms-discovery-$STAMP.txt"

# Keys whose VALUES are safe to show (paths, ports, flags). Everything else: name only.
SAFE_KEYS='^(NODE_ENV|HOST|PORT|API_PREFIX|API_VERSION|APP_NAME|APP_VERSION|DB_HOST|DB_PORT|DB_NAME|DB_USER|DB_SSL|DB_MAX_CONNECTIONS|LOG_DIRECTORY|LOG_LEVEL|TRUST_PROXY|COOKIE_SECURE|COOKIE_SAMESITE|CORS_ALLOWED_ORIGINS|CORS_CREDENTIALS|ENABLE_SWAGGER|MIGRATION_DIRECTORY|TICKET_ATTACHMENT_STORAGE_PATH|REPORT_STORAGE_PATH|REPORT_DEFAULT_TIMEZONE|TICKET_EXPORT_TIMEZONE|SLA_[A-Z_]+|REPORT_WORKER_POLL_MS)$'

exec > >(tee "$OUT") 2>&1

section() { printf '\n==================== %s ====================\n' "$1"; }
run() { printf '\n$ %s\n' "$*"; bash -c "$*" 2>&1 || echo "(exit $?)"; }

section "0. Meta"
echo "discovery_time=$(date -Is)"
echo "run_by=$(id -un) uid=$(id -u) groups=$(id -Gn)"
run "hostname -f; hostname -I"

section "1. OS / kernel / time"
run "cat /etc/redhat-release; uname -r; uname -m"
run "timedatectl 2>/dev/null | sed -n '1,8p'"
run "df -hT / /opt /var /tmp 2>/dev/null"
run "free -h"

section "2. Privileges"
run "sudo -n true && echo 'sudo: passwordless OK' || echo 'sudo: requires password or not allowed'"
run "id $SVC_USER; getent passwd $SVC_USER"
run "sudo -l -U \$(id -un) 2>/dev/null | tail -n 15"

section "3. Tooling available"
for t in node npm npx git tar gzip sha256sum rsync curl wget psql pg_dump pg_restore nginx semanage restorecon setfacl unzip pm2; do
  printf '%-12s %s\n' "$t" "$(command -v $t 2>/dev/null || echo MISSING)"
done
run "node --version; npm --version"
run "pg_dump --version 2>/dev/null; psql --version 2>/dev/null"
run "rpm -qa 2>/dev/null | grep -Ei '^(postgresql|nodejs|nginx|rsync|policycoreutils)' | sort"

section "4. Internet / npm registry reachability"
run "sudo -u $SVC_USER npm config get registry"
run "sudo -u $SVC_USER npm config get proxy; sudo -u $SVC_USER npm config get https-proxy"
run "env | grep -i -E '^(http|https|no)_proxy=' | sed 's/:[^:@/]*@/:***@/'"
run "timeout 20 sudo -u $SVC_USER npm ping 2>&1 | tail -3"
run "timeout 10 curl -sS -o /dev/null -w 'registry.npmjs.org HTTP %{http_code}\n' https://registry.npmjs.org/ 2>&1"

section "5. SELinux / firewall"
run "getenforce; sestatus 2>/dev/null | head -12"
run "getsebool httpd_can_network_connect httpd_read_user_content 2>/dev/null"
run "ls -Zd $APP_ROOT $APP_ROOT/* 2>/dev/null"
run "ls -Zd /var/lib/crm-hrms /var/lib/crm-hrms/* /var/log/crm-hrms 2>/dev/null"
run "sudo firewall-cmd --list-all 2>/dev/null | head -20"

section "6. systemd: API service"
run "systemctl cat $SERVICE"
run "systemctl show $SERVICE -p User -p Group -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p Restart -p ActiveState -p SubState -p ActiveEnterTimestamp"
run "systemctl is-enabled $SERVICE; systemctl is-active $SERVICE"
run "sudo journalctl -u $SERVICE -n 30 --no-pager"
run "systemctl list-unit-files --type=service | grep -Ei 'crm|hrms|sla|grievance'"
run "systemctl list-timers --all --no-pager | grep -Ei 'crm|hrms|sla' || echo 'no CRM timers'"
run "sudo crontab -l 2>/dev/null; sudo crontab -u $SVC_USER -l 2>/dev/null; ls /etc/cron.d"

section "7. Processes / ports"
run "ps -eo pid,user,etime,cmd | grep -E '[n]ode|[p]m2|[n]ginx'"
run "sudo ss -lntp | grep -E ':(80|443|5000|3000|8080)[[:space:]]'"

section "8. Nginx"
run "sudo nginx -t"
run "nginx -V 2>&1 | head -1"
run "ls -l /etc/nginx/conf.d/ /etc/nginx/default.d/ 2>/dev/null"
run "sudo nginx -T 2>/dev/null | grep -nE 'configuration file|server_name|listen|root |alias |proxy_pass|client_max_body_size|disable_symlinks|^user'"
echo
echo "--- server block for $HOSTNAME_FQDN ---"
sudo nginx -T 2>/dev/null | awk -v h="$HOSTNAME_FQDN" '
  /server[[:space:]]*\{/ {buf=""; depth=0; inblk=1}
  inblk {buf=buf $0 "\n"; n=gsub(/\{/,"{"); m=gsub(/\}/,"}"); depth+=n-m;
         if (depth<=0 && buf ~ /server[[:space:]]*\{/) { if (buf ~ h) printf "%s", buf; inblk=0; buf="" } }'

section "9. Application layout"
run "sudo ls -la $APP_ROOT"
run "sudo ls -la $OLD_SERVER"
run "sudo ls -la $OLD_SERVER/dist $OLD_SERVER/dist/workers $OLD_SERVER/dist/data 2>&1 | head -40"
run "sudo ls -la $OLD_SERVER/dist-database 2>&1"
run "sudo ls -1 $OLD_SERVER/migration 2>&1 | tail -n 60"
run "sudo ls -la $APP_ROOT/client | head -15"
run "sudo du -sh $APP_ROOT/client $OLD_SERVER $OLD_SERVER/node_modules 2>/dev/null"
run "sudo find $APP_ROOT -maxdepth 2 -type l -printf '%p -> %l\n'"
run "sudo ls -la $APP_ROOT/releases 2>&1"
echo
echo "--- deployed server package.json (name/version/scripts/deps) ---"
sudo node -e "const p=require('$OLD_SERVER/package.json');console.log(JSON.stringify({name:p.name,version:p.version,type:p.type,scripts:p.scripts,dependencies:p.dependencies},null,2))" 2>&1
run "sudo test -f $OLD_SERVER/package-lock.json && sha256sum $OLD_SERVER/package-lock.json | cut -c1-16"
run "sudo stat -c '%y %n' $OLD_SERVER/dist/app.cjs $APP_ROOT/client/index.html 2>&1"

section "10. Persistent storage / logs"
run "sudo stat -c '%A %a %U:%G %n' $APP_ROOT $OLD_SERVER /var/lib/crm-hrms /var/lib/crm-hrms/* /var/log/crm-hrms 2>&1"
run "sudo du -sh /var/lib/crm-hrms/* 2>/dev/null; sudo find /var/lib/crm-hrms -type f | wc -l"
run "sudo ls -la /var/log/crm-hrms | head -20"
run "sudo ls -la $OLD_SERVER/storage $OLD_SERVER/uploads $OLD_SERVER/logs 2>&1 | head -30"
run "sudo find $OLD_SERVER -maxdepth 3 -type d \\( -name storage -o -name uploads -o -name reports -o -name ticket-attachments \\) -not -path '*/node_modules/*' 2>/dev/null"

section "11. Environment file (names only; whitelisted values)"
run "sudo stat -c '%A %a %U:%G %s bytes %n' $ENV_FILE"
run "sudo ls -la /etc/crm-hrms 2>&1"
echo
echo "--- keys present ---"
sudo awk -F= '/^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=/{gsub(/[[:space:]]/,"",$1); print $1}' "$ENV_FILE" | sort | tr '\n' ' '; echo
echo "--- duplicate keys (should be empty) ---"
sudo awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{print $1}' "$ENV_FILE" | sort | uniq -d
echo "--- whitelisted non-secret values ---"
sudo awk -F= -v re="$SAFE_KEYS" '/^[A-Za-z_][A-Za-z0-9_]*=/{k=$1; if (k ~ re) { sub(/^[^=]*=/,""); print k "=" $0 } }' "$ENV_FILE"
echo "--- line endings (CRLF breaks dotenv values) ---"
sudo grep -c $'\r' "$ENV_FILE" | sed 's/^/CRLF lines: /'

section "12. Database (read-only queries)"
getv() { sudo awk -F= -v k="$1" '$1==k{sub(/^[^=]*=/,""); gsub(/^["'\'']|["'\'']$/,""); print; exit}' "$ENV_FILE" | tr -d '\r'; }
DB_HOST="$(getv DB_HOST)"; DB_PORT="$(getv DB_PORT)"; DB_NAME="$(getv DB_NAME)"; DB_USER="$(getv DB_USER)"
echo "DB target: host=$DB_HOST port=$DB_PORT db=$DB_NAME user=$DB_USER"
run "timeout 5 bash -c 'cat < /dev/null > /dev/tcp/$DB_HOST/$DB_PORT' && echo 'TCP reachable' || echo 'TCP NOT reachable'"

SQL=$(cat <<'EOSQL'
SELECT 'server_version' k, current_setting('server_version') v
UNION ALL SELECT 'server_timezone', current_setting('TimeZone')
UNION ALL SELECT 'database', current_database()
UNION ALL SELECT 'db_size', pg_size_pretty(pg_database_size(current_database()))
UNION ALL SELECT 'current_user', current_user
UNION ALL SELECT 'can_create_in_public', has_schema_privilege('public','CREATE')::text
UNION ALL SELECT 'is_db_owner', (SELECT (pg_get_userbyid(datdba)=current_user)::text FROM pg_database WHERE datname=current_database())
UNION ALL SELECT 'extensions', (SELECT string_agg(extname||' '||extversion, ', ') FROM pg_extension)
UNION ALL SELECT 'tables_count', (SELECT count(*)::text FROM information_schema.tables WHERE table_schema='public')
UNION ALL SELECT 'has_schema_migrations', (to_regclass('public.schema_migrations') IS NOT NULL)::text
UNION ALL SELECT 'has_ticket_sla', (to_regclass('public.ticket_sla') IS NOT NULL)::text
UNION ALL SELECT 'has_sla_work_items', (to_regclass('public.sla_work_items') IS NOT NULL)::text
UNION ALL SELECT 'has_report_definitions', (to_regclass('public.report_definitions') IS NOT NULL)::text
UNION ALL SELECT 'has_user_dashboard_layouts', (to_regclass('public.user_dashboard_layouts') IS NOT NULL)::text;
EOSQL
)
SQL_TABLES="SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1;"
SQL_COUNTS="SELECT 'users' t, count(*) FROM users UNION ALL SELECT 'roles', count(*) FROM roles UNION ALL SELECT 'permissions', count(*) FROM permissions UNION ALL SELECT 'tickets', count(*) FROM tickets UNION ALL SELECT 'not_closed_tickets', count(*) FROM tickets WHERE status <> 'CLOSED';"
SQL_MIG="SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version::int;"

DB_PASSWORD="$(getv DB_PASSWORD)"
if command -v psql >/dev/null 2>&1; then
  echo "(using psql)"
  for q in "$SQL" "$SQL_TABLES" "$SQL_COUNTS" "$SQL_MIG"; do
    PGPASSWORD="$DB_PASSWORD" PGCONNECT_TIMEOUT=8 psql -X -A -F ' | ' -P footer=off \
      -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "$q" 2>&1 || echo "(query failed - continuing)"
    echo
  done
elif sudo test -d "$OLD_SERVER/node_modules/pg"; then
  echo "(psql missing - using node + deployed pg driver)"
  for q in "$SQL" "$SQL_TABLES" "$SQL_COUNTS" "$SQL_MIG"; do
    sudo env PGPASSWORD="$DB_PASSWORD" Q="$q" H="$DB_HOST" P="$DB_PORT" D="$DB_NAME" U="$DB_USER" \
      node -e "
        const {Client}=require('$OLD_SERVER/node_modules/pg');
        const c=new Client({host:process.env.H,port:+process.env.P,database:process.env.D,user:process.env.U,password:process.env.PGPASSWORD,connectionTimeoutMillis:8000});
        c.connect().then(()=>c.query(process.env.Q)).then(r=>{for(const row of r.rows)console.log(Object.values(row).join(' | '))})
         .catch(e=>console.log('(query failed: '+e.message+')')).finally(()=>c.end());" 2>&1
    echo
  done
else
  echo "No psql and no pg driver found - run the DB queries manually."
fi
unset DB_PASSWORD

section "13. Legacy / other apps on host"
run "sudo -u $SVC_USER pm2 ls 2>/dev/null || echo 'pm2 not available for $SVC_USER'"
run "sudo ls -la /opt"

section "14. Local HTTP health"
run "curl -sS -o /dev/null -w 'direct /api/v1/health HTTP %{http_code}\n' --max-time 5 http://127.0.0.1:5000/api/v1/health"
run "curl -sS -o /dev/null -w 'direct /api/v1/health/ready HTTP %{http_code}\n' --max-time 5 http://127.0.0.1:5000/api/v1/health/ready"
run "curl -sS -o /dev/null -w 'nginx / HTTP %{http_code}\n' --max-time 5 -H 'Host: $HOSTNAME_FQDN' http://127.0.0.1/"
run "curl -sS -o /dev/null -w 'nginx /api/v1/health HTTP %{http_code}\n' --max-time 5 -H 'Host: $HOSTNAME_FQDN' http://127.0.0.1/api/v1/health"

section "DONE"
echo "Report written to: $OUT"
echo "Review it for anything sensitive, then send it back."
