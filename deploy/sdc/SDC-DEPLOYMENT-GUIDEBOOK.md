# CRM for HRMS — SDC Production Deployment Guidebook

| | |
|---|---|
| Environment | SDC production — RHEL 9.7, Nginx 1.20.1, Node.js 22.22.2, PostgreSQL 13.23 |
| Application host | `gad-hrms-grievance-webapp.bsdc.gov.in` (192.168.82.54) |
| Public URL used by users | `http://hrms-grievance.bihar.gov.in` |
| Baseline captured | 2026-12-07 15:18 IST (`crm-hrms-discovery-20261207-151809.txt`) |
| Deployment kit | `deploy/sdc/` in this repository |

How to use this book:

- **Part A**: facts about the server. Read it before any change.
- **Part B**: the one-time move to versioned releases. Done once, on 2026-12-07.
- **Part C**: every release after that.
- **Part D**: rollback, operations and troubleshooting.

Never paste `.env` contents, passwords or secrets into tickets, chat or this document.

---

## Part A — Server facts

### A1. Host and access

| Item | Value |
|---|---|
| OS | Red Hat Enterprise Linux 9.7 (Plow), kernel 5.14.0-611, x86_64 |
| Time zone | Asia/Kolkata (IST), NTP synchronised. The DB server also uses Asia/Kolkata, which keeps SLA times consistent. |
| Resources | 31 GiB RAM, no swap. Single 300 GB XFS root (`/`, `/opt`, `/var`, `/tmp` all on it), about 291 GB free. |
| Login account | `hrmsweb` (uid 1001). It has full sudo with a password. **All scripts run as `hrmsweb`.** |
| SELinux | **Disabled**, so no labelling steps are needed |
| Firewall | No firewalld rules reported |
| Internet | Reaches `registry.npmjs.org` directly with no proxy (`npm ping` succeeds) |
| Installed tools | node, npm, git, tar, gzip, sha256sum, curl, psql/pg_dump/pg_restore 13.23, nginx, semanage, setfacl, unzip, pm2 |
| Not installed | `rsync`, `wget`. The scripts don't need either. |

### A2. Application (before the cutover)

| Item | Value |
|---|---|
| API service | `crm-for-hrms.service`: enabled, running since 2026-09-11, `User=hrmsweb`, no `EnvironmentFile` |
| API process | `/usr/bin/node /opt/crm-hrms/server/dist/app.cjs`, listening on **127.0.0.1:5000 only** |
| Working directory | `/opt/crm-hrms/server`. The app loads `.env` from its working directory (`server/src/config/env.js`). |
| Deployed build | `app.cjs` built 2026-09-10. It has no `dist/workers` and no `dist/data`, and its package.json has no exceljs/luxon/pdfkit. |
| Frontend | `/opt/crm-hrms/client` (index.html + assets) |
| Live env file | `/opt/crm-hrms/server/.env`, mode 600, owned by hrmsweb. It has the 50 keys listed in A5. |
| Stale env file | `/etc/crm-hrms/production.env`: root, **mode 644 (world-readable)**, from 29 Aug, not in use. Locked down in Part B. |
| Old attempt | `/opt/crm-hrms/releases/{1.0.0, 20260831-175312, pre-deployment-backup-20260831-175312}` from 31 Aug. Unused; keep until cleanup. |
| Attachments | `/var/lib/crm-hrms/ticket-attachments`: 446 MB, 866 files |
| Logs | `/var/log/crm-hrms/{combined,error,exceptions,http,rejections}` |
| Other workloads | `pm2-hrmsweb.service` (PM2 God daemon, legacy grievance app). **Never touch it.** Also `/opt/grievance`, `/opt/deployement`, `/opt/ds_agent`, `/opt/OV`, `/opt/perf`, and a root cron entry for HP OV perf. |

### A3. Nginx

There is one server block, inside `/etc/nginx/nginx.conf` (`conf.d/` is empty). The worker user is **`nginx`**.

```nginx
server {
    listen 80;  listen [::]:80;
    server_name gad-hrms-grievance-webapp.bsdc.gov.in;
    root /opt/crm-hrms/client;          # -> /opt/crm-hrms/current/client after cutover (only change)
    index index.html;
    server_tokens off;
    client_max_body_size 50M;
    access_log /var/log/nginx/grievance_access.log main;
    error_log  /var/log/nginx/grievance_error.log;
    location /api/   { proxy_pass http://127.0.0.1:5000; ...forwarded headers, 60s timeouts... }
    location /assets/ { try_files $uri =404; expires 1y; add_header Cache-Control "public, immutable"; }
    location /        { try_files $uri $uri/ /index.html; }
    location ~ /\.(?!well-known).* { deny all; }
}
```

Nothing on the host listens on 443. TLS for `hrms-grievance.bihar.gov.in`, if any, is handled in front of this host.

### A4. Database

| Item | Value |
|---|---|
| Server | 192.168.60.146:5432, PostgreSQL **13.23**, time zone Asia/Kolkata |
| Database / user | `crm_hrms` / `crmuser`. crmuser is not the DB owner but **owns all 25 tables** and can CREATE in `public`. |
| Size | 24 MB. 24 users, 8 roles, 34 permissions, 6 574 tickets, 3 640 contacts. |
| Extensions | plpgsql only. None needed: `gen_random_uuid()` is built into PG 13. |
| Applied migrations | 001–018, applied 2026-09-07. **Checksums match the repository byte for byte.** |
| Pending in this release | **019–046 (28 migrations)**: SLA, reports, dashboards, contacts `is_active`, worker queue |
| Migration 039 pre-check | `UNIQUE(contacts.mobile_phone)`: 0 duplicate mobile groups, so it is safe |
| Roles in use | admin 2, agent 10, bpsm 1, developer 1, devteam 5, manager 4, projectconsultant 0, superadmin 1 |
| Client tools on web host | psql/pg_dump/pg_restore 13.23 (same version as the server) |

### A5. Environment keys

The live `.env` has these keys (names only): API_PREFIX, API_VERSION, APP_NAME, APP_VERSION, BCRYPT_SALT_ROUNDS, COMPRESSION_LEVEL, COMPRESSION_THRESHOLD, COOKIE_SECRET, CORS_ALLOWED_ORIGINS, CORS_CREDENTIALS, DB_CONNECTION_RETRIES, DB_CONNECTION_RETRY_DELAY, DB_CONNECTION_TIMEOUT, DB_HOST, DB_IDLE_TIMEOUT, DB_MAX_CONNECTIONS, DB_NAME, DB_PASSWORD, DB_PORT, DB_SLOW_QUERY_THRESHOLD, DB_USER, DEFAULT_ORGANIZATION_CODE, DEFAULT_ORGANIZATION_NAME, DEFAULT_ORGANIZATION_STATUS, ENABLE_REQUEST_LOGGING, ENABLE_SWAGGER, HOST, JSON_LIMIT, JWT_EXPIRES_IN, JWT_REFRESH_EXPIRES_IN, JWT_SECRET, LOG_DIRECTORY, LOG_LEVEL, LOG_MAX_FILES, LOG_MAX_SIZE, LOG_ZIPPED_ARCHIVE, MIGRATION_DIRECTORY, NODE_ENV, PARAMETER_LIMIT, PORT, RATE_LIMIT_AUTH_MAX_REQUESTS, RATE_LIMIT_AUTH_WINDOW, RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW, SEED_DEVELOPER_EMAIL, SEED_DEVELOPER_PASSWORD, SEED_DEVELOPER_USERNAME, TICKET_ATTACHMENT_STORAGE_PATH, TRUST_PROXY, URLENCODED_LIMIT.

The canonical file `/etc/crm-hrms/crm-for-hrms.env` keeps all of these and changes three:

| Key | Old | New | Why |
|---|---|---|---|
| `REPORT_STORAGE_PATH` | *(missing)* | `/var/lib/crm-hrms/reports` | If unset, reports go to `<cwd>/storage/reports`, which is inside the release folder, so every release would lose them |
| `LOG_LEVEL` | `debug` | `info` | `debug` logs every DB query |
| `CORS_ALLOWED_ORIGINS` | localhost:5173, localhost:4173, http://hrms-grievance.bihar.gov.in | `http://hrms-grievance.bihar.gov.in,https://hrms-grievance.bihar.gov.in` | Removes the development origins and keeps the public URL over http and https |

Values the code depends on:

- `MIGRATION_DIRECTORY=./migration`, a path relative to the working directory. Always run migrations from `<release>/server`.
- `HOST=127.0.0.1` and `PORT=5000`. Node must never bind publicly.
- `TICKET_ATTACHMENT_STORAGE_PATH` and `LOG_DIRECTORY` are absolute paths under `/var`, so they survive releases.

### A6. What the new code needs at runtime

- **SLA worker, a separate process.** `server.js` starts only the report generation job inside the API. `dist/workers/slaWorker.cjs` must run as its own service (`crm-for-hrms-sla-worker.service`). Without it, SLA clocks and breaches never update.
- **`node_modules`:**
  - `app.cjs` and the worker bundles include all their dependencies.
  - The DB bundles (`dist-database/*.mjs`) import packages at runtime, so `npm ci --omit=dev` is required in every release.
  - The production dependencies are pure JavaScript, with no native builds.
- **PDF fonts.** `dist/data/*.afm` must be shipped, or PDF reports fail with `ENOENT Helvetica.afm`.

---

## Part B — One-time cutover (2026-12-07)

### B0. Target layout

```
/opt/crm-hrms/
├── current -> releases/<releaseId>          # the only "active" pointer (backend + frontend)
├── releases/<releaseId>/                     # immutable, e.g. 20261207-093000-1a2b3c4
│   ├── RELEASE.json                          # commit, branch, lock hash, migration checksums
│   ├── client/                               # Vite build (755/644, readable by nginx)
│   ├── server/        (750)                  # dist/, dist-database/, migration/, node_modules/
│   │   └── .env -> /etc/crm-hrms/crm-for-hrms.env
│   └── deploy/                               # scripts + systemd units of this release
├── server/, client/                          # LEGACY - untouched, rollback target until acceptance
├── .deploy-state                             # current / previous / cutover backup / DB backup
└── deployments.log                           # one line per deploy or rollback
/etc/crm-hrms/crm-for-hrms.env   root:hrmsweb 640
/var/lib/crm-hrms/{ticket-attachments,reports}
/var/log/crm-hrms/{...,sla-worker,jobs}
/var/backups/crm-hrms/{db,app,config,logs}   hrmsweb 700
```

| Component | After the cutover |
|---|---|
| `crm-for-hrms.service` | `WorkingDirectory=/opt/crm-hrms/current/server`, `ExecStart=/usr/bin/node /opt/crm-hrms/current/server/dist/app.cjs` |
| `crm-for-hrms-sla-worker.service` | **New.** `PartOf=crm-for-hrms.service`, logs to `/var/log/crm-hrms/sla-worker` |
| Nginx | Only `root` changes, to `/opt/crm-hrms/current/client`. Routine releases need no Nginx reload. |

### B1. Kit contents (`deploy/sdc/`)

| File | Runs on | Purpose |
|---|---|---|
| `build-crm-for-hrms-sdc.ps1` | Windows | Gated build (clean git, tests, builds), then the release bundle, an optional offline npm cache, and `SHA256SUMS` |
| `sdc-discovery.sh` | SDC | Read-only inventory (produced Part A) |
| `sdc-setup-once.sh` | SDC | One-time preparation with **no downtime**: env file, directories, legacy snapshot |
| `sdc-deploy.sh` | SDC | Every release, with the options `--migrate`, `--seed-rbac`, `--stage-only`, `--deps online/offline` and `--sla-backfill-review`. It performs the cutover automatically on first use. |
| `sdc-rollback.sh` | SDC | Switch back to the previous or a named release, or back to the legacy layout |
| `systemd/*.service` | SDC | API and SLA worker units. They travel inside every release. |

### B2. Before the window (no downtime)

**1. Windows: commit the kit and build.**

```powershell
Set-Location D:\Projects\crmForHRMS
git status            # the build refuses a dirty tree
git add .gitattributes deploy/sdc
git commit -m "Add SDC deployment kit"
powershell -ExecutionPolicy Bypass -File deploy\sdc\build-crm-for-hrms-sdc.ps1
# Output: D:\Projects\crm-for-hrms-releases\<releaseId>\
```

The build stops, and produces no package, if any of these fail:

- the git tree is clean
- the backend tests pass
- the backend, worker and DB bundles build
- the frontend builds in an isolated copy
- every required artifact exists
- shell scripts and units use LF line endings, and every migration file is byte-identical to the commit
  (migrations are `-text` in `.gitattributes`: 016–018 were applied on SDC with CRLF bytes and must stay that way)
- the package contains no `.env`, `node_modules` or `src`

**2. Upload with WinSCP.** Use binary mode. Copy *every* file in the output folder to `/tmp/crm-hrms/` on 192.168.82.54 as `hrmsweb`.

```bash
mkdir -p /tmp/crm-hrms && chmod 750 /tmp/crm-hrms     # before uploading
cd /tmp/crm-hrms && sha256sum -c SHA256SUMS           # all lines must say OK
```

**3. One-time preparation (no downtime, safe to re-run).**

```bash
cd /tmp/crm-hrms
bash sdc-setup-once.sh
```

This script:

- creates the reports, SLA-worker, jobs and backup directories
- snapshots the legacy client, server, `.env`, unit and nginx.conf to `/var/backups/crm-hrms/app/legacy-<ts>/`
- sets `/etc/crm-hrms/production.env` to mode 600
- creates `/etc/crm-hrms/crm-for-hrms.env` from the live `.env` with the three changes in A5
- checks every required key and runs `nginx -t`

Review the "Keys that differ" output. It should list only `CORS_ALLOWED_ORIGINS`, `LOG_LEVEL` and `REPORT_STORAGE_PATH`.

**4. Stage and verify the release (no downtime).**

```bash
bash sdc-deploy.sh --bundle crm-for-hrms-<releaseId>.tar.gz --migrate --seed-rbac --stage-only
```

This does everything except stop anything:

- verifies the checksum and manifest
- extracts the release to `/opt/crm-hrms/releases/<releaseId>`
- runs `npm ci --omit=dev`
- checks that the artifacts exist, the `.env` link resolves, `pg` loads and the `nginx` user can read the client
- runs the migration preflight: it compares each applied migration's checksum with `schema_migrations`, so it should report "Applied: 18, Pending: 28"
- runs `nginx -t`

If it prints `STAGED AND VERIFIED`, you're ready for the window.

**5. Optional but recommended: rehearsal on a copy of production data.** See B5.

### B3. In the maintenance window

```bash
cd /tmp/crm-hrms
bash sdc-deploy.sh --bundle crm-for-hrms-<releaseId>.tar.gz --migrate --seed-rbac --sla-backfill-review ask
```

The script reuses the staged release, with no second extract or `npm ci`. It then:

1. **Prints the plan and asks for confirmation.** You type `DEPLOY <releaseId>`, then `APPLY DATABASE CHANGES`.
2. **Stops the API** (the window starts).
3. **Backs up the database:** `pg_dump -Fc` to `/var/backups/crm-hrms/db/crm_hrms-before-<rid>-<ts>.dump`, verified with `pg_restore --list` and given a sha256.
4. **Applies migrations 019–046** from `<release>/server`. Each one runs in its own transaction. Afterwards the script checks that `schema_migrations` has 46 rows.
5. **Runs the RBAC seeder.** It's idempotent: no password resets and no duplicate users.
6. **Cuts over:**
   - backs up the unit and nginx.conf to `/var/backups/crm-hrms/config/cutover-<ts>/`
   - switches the `current` symlink
   - installs both units, then runs `daemon-reload` and `enable`
   - changes the Nginx root and runs `nginx -t`
7. **Starts the API and runs health checks:**
   - `/api/v1/health` and `/api/v1/health/ready` directly
   - starts the SLA worker and checks it is active
   - reloads Nginx
   - checks `/`, `/login` (SPA fallback), `/api/v1/health/ready` and one JS asset through Nginx with the host header

   The window ends here.
8. **Writes the state** to `.deploy-state` and `deployments.log`.
9. **Asks about the SLA backfill review scan.** See D4 before answering. For today, **answer N**.

**If anything fails after the API stops, the script recovers by itself:**

| Where it failed | What the script does |
|---|---|
| Before the release was activated | Restarts the old application unchanged |
| After activation | Restores the legacy unit and nginx.conf, removes `current` and restarts the legacy app |

Database changes are **never** reverted automatically. The script prints the backup path. See D3.

Expected downtime is 3–8 minutes: the backup takes seconds at 24 MB, and the migrations take seconds.

### B4. Acceptance (in the browser at `http://hrms-grievance.bihar.gov.in`)

| Area | Check |
|---|---|
| Login | superadmin, admin, manager and agent accounts log in and out, and the session refreshes |
| RBAC | Pages are hidden or shown per role. **Assign the new report, dashboard and SLA permissions to non-system roles (manager, agent, bpsm, devteam, ...) in the Roles Permission Matrix.** The seeder and migrations grant only the fixed system roles. |
| Tickets | List, search, filters, details. Create a test ticket and update it. |
| Attachments | Download an **old** attachment (from before the deployment) and upload a new one. The file appears under `/var/lib/crm-hrms/ticket-attachments`. |
| SLA | Configure the business calendar, holidays and policies (D4). Then create a qualifying ticket; its SLA state appears and changes. |
| Reports | Generate the SLA compliance and ticket details reports as PDF and Excel and download them. Files appear in `/var/lib/crm-hrms/reports`. |
| Dashboards | Cards, charts and filters load with no 403/500 errors |
| Browser | Refresh a nested route (no 404). The console shows no CORS errors and no `:5000` URLs. |
| Logs | Commands below |

```bash
sudo journalctl -u crm-for-hrms -p err --since "30 min ago" --no-pager
sudo journalctl -u crm-for-hrms-sla-worker --since "30 min ago" --no-pager | tail -20   # "SLA worker cycle completed"
sudo tail -n 50 /var/log/nginx/grievance_error.log
ls -l /var/lib/crm-hrms/reports
```

### B5. Rehearsal on WSL with a copy of production data (recommended)

This catches migration or seeder surprises before production does. **Production data includes citizens' personal details.** Copy it to the laptop only if SDC policy allows. Keep it on an encrypted disk and delete it afterwards.

```bash
# On SDC (read-only, no downtime):
pg_dump -h 192.168.60.146 -U crmuser -d crm_hrms -W -Fc --no-owner --no-acl -f /tmp/crm-hrms/rehearsal.dump
# Download it with WinSCP to D:\Projects\crm-for-hrms-releases\rehearsal.dump, then on SDC:
rm -f /tmp/crm-hrms/rehearsal.dump
```

```bash
# In WSL Ubuntu
RID=<releaseId>
REL=~/crm-rehearsal/$RID
mkdir -p "$REL" && tar -xzf /mnt/d/Projects/crm-for-hrms-releases/$RID/crm-for-hrms-$RID.tar.gz -C "$REL" --strip-components=1
cd "$REL/server" && npm ci --omit=dev

# Rehearsal env: copy of the WSL env pointing at a scratch DB and scratch dirs
sudo cat /etc/crm-for-hrms/crm-for-hrms.env > .env && chmod 600 .env
DBU="$(sed -n 's/^DB_USER=//p' .env)"
sed -i -e 's/^DB_NAME=.*/DB_NAME=crm_hrms_rehearsal/' -e 's/^PORT=.*/PORT=5055/' \
       -e 's/^MIGRATION_DIRECTORY=.*/MIGRATION_DIRECTORY=.\/migration/' .env
mkdir -p ../scratch/{logs,reports,attachments}
for kv in "LOG_DIRECTORY=$REL/scratch/logs" "REPORT_STORAGE_PATH=$REL/scratch/reports" \
          "TICKET_ATTACHMENT_STORAGE_PATH=$REL/scratch/attachments"; do
  k="${kv%%=*}"; grep -q "^$k=" .env && sed -i "s#^$k=.*#$kv#" .env || echo "$kv" >> .env
done

sudo -u postgres dropdb --if-exists crm_hrms_rehearsal
sudo -u postgres createdb -O "$DBU" crm_hrms_rehearsal
pg_restore -h localhost -U "$DBU" -W --no-owner --no-acl -d crm_hrms_rehearsal /mnt/d/Projects/crm-for-hrms-releases/rehearsal.dump

node dist-database/migrate.mjs                 # expect 28 applied
node dist-database/migrate.mjs                 # expect 0 applied, 46 skipped
node dist-database/seed-rbac.mjs
node dist-database/seed-rbac.mjs               # second run must change nothing (idempotent)
node dist/app.cjs &  APP=$!; sleep 5
curl -fsS http://127.0.0.1:5055/api/v1/health/ready && echo READY
kill $APP

# Clean up personal data
sudo -u postgres dropdb crm_hrms_rehearsal
rm -f /mnt/d/Projects/crm-for-hrms-releases/rehearsal.dump .env
```

---

## Part C — Routine releases

### C1. Choosing a mode

| Situation | Command (on SDC, in `/tmp/crm-hrms`) |
|---|---|
| Code or frontend only, no new migrations | `bash sdc-deploy.sh --bundle <bundle>` |
| New migrations | `bash sdc-deploy.sh --bundle <bundle> --migrate` |
| New migrations and new permissions or system roles in the seeder | `bash sdc-deploy.sh --bundle <bundle> --migrate --seed-rbac` |
| Seeder only (no pending migrations) | `bash sdc-deploy.sh --bundle <bundle> --seed-rbac` |
| Prepare during the day, activate in the evening | Add `--stage-only` first, then run the same command without it |

You don't have to work out whether a release contains migrations:

- **Pending migrations but no `--migrate`:** the script refuses, before stopping anything.
- **An applied migration file was edited:** the script refuses (checksum mismatch).
- **The DB has a migration this release lacks (a downgrade):** the script refuses.
- **`--migrate` or `--seed-rbac` given:** a verified `pg_dump` is always taken before any change.

### C2. Standard sequence

```powershell
# Windows
git status; git log -1 --oneline
powershell -ExecutionPolicy Bypass -File deploy\sdc\build-crm-for-hrms-sdc.ps1
```

```bash
# SDC as hrmsweb, after uploading every file to /tmp/crm-hrms/
cd /tmp/crm-hrms && sha256sum -c SHA256SUMS
bash sdc-deploy.sh --bundle crm-for-hrms-<rid>.tar.gz [--migrate] [--seed-rbac]
# afterwards
rm -f /tmp/crm-hrms/*      # release is now under /opt/crm-hrms/releases
```

Downtime for a code-only release is about 10–30 seconds: stop, switch the symlink, start and check health. Nginx isn't reloaded. Because the frontend changes with the same symlink, the backend and frontend always come from the same release.

### C3. When SDC has no internet (offline dependencies)

You might add a new npm package while SDC is offline. Ship the packages along with the release:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\sdc\build-crm-for-hrms-sdc.ps1 -OfflineDeps
```

This also produces `crm-for-hrms-npm-cache-<lock12>.tar.gz`:

1. **Builds the cache.** It runs `npm ci --omit=dev --cache <dir>` against the exact `package-lock.json`, so the cache holds every package tarball in the lock file.
2. **Tests it on Windows.** It deletes `node_modules` and reinstalls with `--offline` from that cache alone. If anything is missing, the build fails.
3. **Records the lock hash.** It stamps the cache with `LOCK_SHA256`. The deploy refuses a cache built for a different lock file.

```bash
bash sdc-deploy.sh --bundle crm-for-hrms-<rid>.tar.gz --deps offline \
     --npm-cache crm-for-hrms-npm-cache-<lock12>.tar.gz [--migrate] [--seed-rbac]
```

On SDC, npm installs with `npm ci --offline` and verifies the integrity of each package against the lock file. Nothing is downloaded.

**Why not copy `node_modules`?** A cache keeps npm's integrity checks and builds the tree on Linux itself. If a future dependency ships platform-specific binaries, the install fails during staging, before any downtime. If that happens, build the cache from WSL (Linux) instead. The same `npm ci --omit=dev --cache` command works there.

### C4. Release record

`/opt/crm-hrms/deployments.log` gets one line per run, recording release, commit, previous release, migrate/seed flags, deps mode, DB backup and result. Each run also keeps a full log at `/var/backups/crm-hrms/logs/deploy-<ts>.log`. For the change register, also record who approved it and the acceptance result.

---

## Part D — Rollback, operations, troubleshooting

### D1. Application rollback (code and frontend; database stays as is)

```bash
bash /opt/crm-hrms/current/deploy/sdc-rollback.sh --list
bash /opt/crm-hrms/current/deploy/sdc-rollback.sh --to-previous
bash /opt/crm-hrms/current/deploy/sdc-rollback.sh --to <releaseId>
```

Each command:

1. checks that the target release is complete and was fully staged
2. asks you to type `ROLLBACK`
3. stops the worker and the API, switches `current`, starts the API, checks health, then starts the worker
4. records the rollback in `.deploy-state` and `deployments.log`

### D2. Undo the one-time cutover (back to the legacy layout)

```bash
bash /opt/crm-hrms/current/deploy/sdc-rollback.sh --to-legacy
```

This restores the original `crm-for-hrms.service` and nginx.conf from the cutover backup. It also disables the SLA worker and renames `current` to `current.disabled-<ts>`, so the next deploy redoes the cutover. The legacy app then runs from `/opt/crm-hrms/server` with its own untouched `.env`.

The legacy build (10 Sep) predates reports and SLA. It ignores the new tables, so it runs against the migrated schema. Keep `/opt/crm-hrms/server` and `client` until acceptance plus a retention period have passed.

### D3. Database recovery (manual, needs approval)

Migrations are not reversible by script. Restoring the backup **discards every change made after the backup**: tickets, comments and logins. Use it only when the data is wrong, never just to undo code. Order of preference:

1. **Fix forward** with a new migration.
2. **Inspect first:** restore into a scratch database (the DBA must create it, because crmuser has no CREATEDB):
   `pg_restore -h 192.168.60.146 -U crmuser -W --no-owner -d <scratch_db> <dump>`
3. **Full restore** (DBA, during downtime, API stopped):
   `pg_restore -h 192.168.60.146 -U crmuser -W --clean --if-exists --no-owner -d crm_hrms <dump>`
   Then roll back the application to the release that matches that schema.

Backups are kept in `/var/backups/crm-hrms/db/` (mode 600). Copy significant ones off the host according to SDC policy.

### D4. SLA after deployment

**What exists right after the deployment:**

- The SLA tables are created by migrations 020–043 and are **empty**.
- **No SLA calendar or policy exists.** Until an admin configures a business calendar, holidays and policies under SLA settings, **no ticket gets SLA tracking**.

**How tickets get tracked:**

| Ticket | Behaviour (from the code) |
|---|---|
| Created after deployment | SLA starts at creation when an enabled policy matches (`ticket.service.js` → `slaEngine.syncTicket`) |
| Existing open ticket, **next updated** after policies exist | SLA starts **at the time of that update**, not at the original creation time (`slaEngine.service.js`: no runtime + matching policy → `activate(now)`) |
| Existing ticket never touched again | No SLA |

**SLA backfill review (`--sla-backfill-review ask|yes|no`):**

- `slaBackfill.cjs` is **review-only by design**. It throws if `SLA_BACKFILL_DRY_RUN=false`.
- It queues every ticket without an SLA record as `BACKFILL_REVIEW`. The worker then marks those tickets `MANUAL_REVIEW`.
- It never starts a clock, because the original qualification time can't be proven.
- Today, with no policies configured, it would flag all 6 574 tickets for nothing, so answer **N**.
- Run it later, after policies exist, if you want a list of untracked tickets:
  ```bash
  cd /opt/crm-hrms/current/server && SLA_BACKFILL_DRY_RUN=true LOG_DIRECTORY=/var/log/crm-hrms/jobs node dist/workers/slaBackfill.cjs
  ```

**Starting SLA for all open tickets at once.** The current code has no such option. It needs a small reviewed code change: a one-time job that calls `syncTicket` for each open ticket after policies are configured, with clocks starting at the run time. Ship it as a normal release.

**Reconciliation.** `slaReconciliation.cjs` repairs stale runtimes. It runs on demand only; there is no timer:

```bash
cd /opt/crm-hrms/current/server && LOG_DIRECTORY=/var/log/crm-hrms/jobs node dist/workers/slaReconciliation.cjs
```

### D5. Day-to-day commands

```bash
systemctl status crm-for-hrms crm-for-hrms-sla-worker --no-pager
sudo systemctl restart crm-for-hrms          # PartOf= restarts the SLA worker as well
sudo journalctl -u crm-for-hrms -f -o cat
sudo journalctl -u crm-for-hrms-sla-worker -f -o cat
readlink -f /opt/crm-hrms/current; cat /opt/crm-hrms/.deploy-state; tail /opt/crm-hrms/deployments.log
curl -fsS http://127.0.0.1:5000/api/v1/health/ready
curl -fsS -H 'Host: gad-hrms-grievance-webapp.bsdc.gov.in' http://127.0.0.1/api/v1/health
sudo du -sh /var/lib/crm-hrms/* /var/backups/crm-hrms/* /opt/crm-hrms/releases
```

**Retention.** Keep at least the current release, the previous one and the last known-good release. To delete an old release:

```bash
cat /opt/crm-hrms/.deploy-state                       # never delete current or previous
sudo rm -rf /opt/crm-hrms/releases/<old-releaseId>    # check the exact path before pressing Enter
```

### D6. Troubleshooting

| Symptom | Check first |
|---|---|
| Deploy refuses: "pending migrations" | Re-run with `--migrate` |
| Deploy refuses: "checksum mismatch" | An already-applied migration file was edited, or its line endings changed (CRLF↔LF counts as an edit). Restore its original bytes in git and add a **new** migration instead. Never "fix" line endings of migrations. |
| Offline install fails | The cache doesn't match the lock file, or a package is missing. Rebuild with `-OfflineDeps` from the same commit. |
| API won't start | `journalctl -u crm-for-hrms -n 100`; `readlink -f /opt/crm-hrms/current/server/.env`; missing env key error |
| 502 through Nginx | API not listening on 127.0.0.1:5000, or still starting. Check `grievance_error.log`. |
| 403 / 404 on the frontend | `ls -l /opt/crm-hrms/current/client/index.html`; release folders must be 755. Check `nginx -T | grep root`. |
| CORS error in the browser | The origin the browser shows (scheme + host) must be listed exactly in `CORS_ALLOWED_ORIGINS` |
| `ENOENT ... Helvetica.afm` | `dist/data` missing. Rebuild; the build script checks for it. |
| Reports fail to write | `REPORT_STORAGE_PATH` and its permissions; `sudo -u hrmsweb test -w /var/lib/crm-hrms/reports` |
| SLA not moving | Worker active? Policies configured? `journalctl -u crm-for-hrms-sla-worker`; check `SELECT status,count(*) FROM sla_work_items GROUP BY 1;` |

### D7. Rules

- Never package or print `.env`, secrets, `node_modules`, `.git`, `src`, logs, uploads or report files.
- Never modify a release folder after activation. Every change is a new release.
- Never delete `/var/lib/crm-hrms`, `/var/log/crm-hrms`, `/var/backups/crm-hrms`, or the legacy `server`/`client` before acceptance.
- Never run `npm audit fix` on the server. Never run `pm2 kill`, `pm2 delete` or `pm2 start` (they belong to another application).
- Never edit an applied migration. Add a new one.
- Node stays on 127.0.0.1:5000.

---

## Follow-up actions (after acceptance)

1. Delete `/etc/crm-hrms/production.env` (stale, contains secrets), and the August leftovers under `/opt/crm-hrms/releases/` after archiving them.
2. **`server/.env.production` and `client/.env.production` are tracked in git.** If the server file holds real secrets, rotate them (JWT, cookie, DB, seed developer password) and stop tracking the file.
3. After a stable period, archive and remove the legacy `/opt/crm-hrms/server` and `client`. After that, rollback goes only to versioned releases.
4. Decide whether to build a one-time "activate SLA for open tickets" job (D4).
5. Consider HTTPS for `hrms-grievance.bihar.gov.in` if it isn't already terminated upstream, then set `COOKIE_SECURE=true`.
