# UAT deployment runbook - `v4.aasbtech.com`

**Status:** V4 is **live** on `https://v4.aasbtech.com`; V3 remains live on `https://aasbtech.com`. The reboot test
passed on 2026-12-02, the Merimen shadow run and manager/clerk review passed, and the host now runs `4f25d5f`
(Merit footer, listing fix, cold-auth fix); sign-in is verified. Next: the full smoke matrix and the real SFTP test.
The owner operates SSH; the agent has not connected to the host.

This is the release-specific companion to **`docs/deployment/README.md`** and **`docs/migration-plan.md`**. The production V3
site stays live and untouched throughout. V4 gets its own directory, schema, port, Nginx server block, PM2 apps,
documents view, Merimen shadow folder and mail sink.

## 0. Release and safety

| Item              | Value                                                                     |
| ----------------- | ------------------------------------------------------------------------- |
| Latest code       | `e76fdf3` (deployment docs) after `4f25d5f` (release docs)        |
| Live UAT artifact | `4f25d5f`; API and web bundles deployed; Merit footer live       |
| Gates             | 509 API + 58 web + 4 Playwright; typecheck, lint and build green          |
| Latest migrations | `20261201120000_merimen_ingest` plus the claim/fraud/TAT migrations       |
| Seed after deploy | **41 permissions / 181 role_permissions**                                 |
| Public URL        | `https://v4.aasbtech.com`                                                 |
| V3 public URL     | `https://aasbtech.com` (unchanged)                                        |

## Live deployment log - 2026-12-01

Completed on the host:

- `v4` A record resolves to `152.42.220.232`.
- `aasb` service user created; no SSH/login; separate nvm Node `v22.23.4`, pnpm `12.23.0`, PM2 `6.0.14`.
- V4 checkout at `/var/www/aasbtech-app-v1`; CI artifact overlaid.
- `v4` schema restored from the 26 MB V4 dump: 45,630 casefiles, 191 users, 1 Merimen batch, 171 pending rows.
- Seed reports **41 / 181**; `db:check` passed; 17 migrations current.
- Overlay documents at `/srv/aasb-uat-docs/merged`, upper/work on `/mnt/volume_sgp1_01/aasb/uat-overlay`.
- Mailpit installed as `mailpit.service` on `127.0.0.1:1025/8025`; `paandian.uat@aasbtech.com` created.
- New Nginx site `aasb-v4`; webroot certificate; ACME renewal dry-run passed; V3 still HTTP 200.
- V4 API/worker online; `pm2-aasb` unit corrected to the `aasb` nvm paths; `pm2 save` done.
- V3 PM2 dump saved; `pm2-paandian` unit corrected to the `paandian` nvm path; empty `pm2-root` disabled.
- Reboot performed on 2026-12-02: V3, V4, MySQL, Nginx, Mailpit, both PM2 units and the docs overlay returned; V3
  `https://aasbtech.com` 200 and V4 `/readyz` healthy.
- Post-reboot issue: V4 `/readyz` returned 503 and login 500 because MySQL 8 `caching_sha2_password` needed the server
  RSA key after its auth cache went cold. Fixed in `c97c15b` by setting `allowPublicKeyRetrieval: true` on the V4 pool;
  deployed and verified.
- The stale UAT avatar key was removed, clearing the `/account/photo` 404s; the web bundle was rebuilt so the listing
  card fix is live.
- Merimen shadow run on 2026-12-02: `merimen-uat-sample.csv` produced 1 batch / 1 row; the re-sent copy produced
  **0 rows / 1 skipped**; housekeeping dry run reported **0** deletions.
- Manager/clerk review on 2026-12-02: `uat.manager` approved row **#172** by selecting a department; a new casefile was
  created for `UAT-CLAIM-0001`. `uat.clerk` signed in and confirmed Integrations without Admin. The audit feed records
  `INTEGRATION_ROW_APPROVED` by `uat.manager`.

Still pending: the full UAT smoke matrix and the real SFTP test.

**Toolchain rule (confirmed on the live host):** V4 runs as `aasb` under its own nvm Node `v22.23.4`; the system
`/usr/bin/node` is v18 and must not be used. `sudo -u aasb -H bash -lc` still resolved `/usr/bin/node` on this host, so
every V4 command must start with `source ~/.nvm/nvm.sh`. PM2 daemons are per user; V3's `paandian` list and V4's `aasb`
list are separate. See `docs/deployment/README.md` and `docs/deployment/03-prod-fresh-deployment.md`.

**Do not:**

- edit or replace `/etc/nginx/sites-available/aasbtech`;
- run `db:reset`, `migrate-v3*`, `db:migration` or an ETL against the host;
- point V4 at `/var/www/application/csv_inbound` (V3's live Merimen folder);
- point `DOCS_ROOT` or the Nginx docs alias at `/mnt/volume_sgp1_01/aasb/docs`;
- stop Nginx or MySQL for the certificate.

V3 currently serves from `/var/www/application/aasbtech/app/views` on `aasbtech.com`; V3's backend is `do_app` on
`127.0.0.1:8090`. Confirm the PM2 name and process user with `pm2 ls` before starting; do not change them.

## 1. Prove V3 is healthy first

```bash
# Run as the V3 owner (the process may be paandian or root, depending on the current host).
pm2 ls

curl -fsSI https://aasbtech.com/ | head -n 1
sudo nginx -t
```

Save the `pm2 ls` output. If V3 is not healthy, stop here. V4 runs under a separate `aasb` PM2 daemon later, so the two
process lists are intentionally separate.

## 2. DNS: add only the `v4` record

In DigitalOcean DNS for `aasbtech.com`:

| Type | Hostname | Value            | TTL |
| ---- | -------- | ---------------- | --- |
| A    | `v4`     | `152.42.220.232` | 300 |

Leave these exactly as they are: the `@` and `www` A records, the three DigitalOcean NS records, and any MX records.
Do not change nameservers or the apex.

Verify from the laptop and from the host:

```bash
dig +short v4.aasbtech.com @ns1.digitalocean.com
dig +short v4.aasbtech.com
```

Wait until both return `152.42.220.232` before running Certbot.

## 3. Create the `aasb` runtime user and V4 directory

```bash
getent passwd aasb || sudo adduser --system --group --home /home/aasb --shell /bin/bash aasb

sudo mkdir -p /var/www/aasbtech-app-v1 /var/backups/aasb
sudo chown -R aasb:aasb /var/www/aasbtech-app-v1 /var/backups/aasb

sudo -u aasb git clone https://github.com/Paandian/aasbtech-app-v1.git /var/www/aasbtech-app-v1
cd /var/www/aasbtech-app-v1
sudo -u aasb git fetch --prune origin
sudo -u aasb git checkout --force a71e284
```

If the directory already exists, use the last three commands only. `pnpm` must be on `aasb`'s path; if not, prefix the
commands with `sudo -u aasb -H bash -lc '...'` or add corepack to that user's PATH.

## 4. Get the tested build artifact

On the laptop, download the green CI artifact:

```bash
gh run download 46481026352 -n build -D build-artifact
scp -r build-artifact paandian@152.42.220.232:/tmp/aasb-build
```

On the host:

```bash
sudo chown -R aasb:aasb /tmp/aasb-build

cd /var/www/aasbtech-app-v1
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
sudo -u aasb mkdir -p "/var/backups/aasb/$STAMP"
for dir in apps/api/dist apps/web/dist packages/contracts/dist; do
  if [ -d "$dir" ]; then
    sudo -u aasb mkdir -p "/var/backups/aasb/$STAMP/$(dirname "$dir")"
    sudo -u aasb cp -R "$dir" "/var/backups/aasb/$STAMP/$dir"
  fi
done

for dir in apps/api/dist apps/web/dist packages/contracts/dist; do
  sudo -u aasb rm -rf "$dir"
  sudo -u aasb mkdir -p "$(dirname "$dir")"
  sudo -u aasb cp -R "/tmp/aasb-build/$dir" "$dir"
done
echo "backup: /var/backups/aasb/$STAMP"
```

The git checkout supplies `package.json`, the lockfile, the Prisma migrations and `deploy/`; the artifact supplies the
tested JavaScript.

## 5. Configure `.env`

```bash
sudo -u aasb cp deploy/staging.env.example .env
sudo -u aasb chmod 600 .env
sudo -u aasb nano .env
```

Set at least:

```dotenv
NODE_ENV=production
API_HOST=127.0.0.1
PORT=8080
DATABASE_URL=mysql://aasb_app:<password>@127.0.0.1:3306/v4
APP_WEB_URL=https://v4.aasbtech.com
JWT_SECRET=<openssl rand -base64 48 on the server>
APP_ENCRYPTION_KEY=<openssl rand -base64 32 on the server>

MAIL_TRANSPORT=smtp
SMTP_HOST=<test sink host>
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<test sink user>
SMTP_PASSWORD=<test sink password>
SMTP_FROM="AASB UAT <no-reply@example.test>"

DOCS_ROOT=/srv/aasb-uat-docs/merged
DOCS_ACCEL_PREFIX=/internal-docs

MERIMEN_ENABLED=false
MERIMEN_SOURCE=local
MERIMEN_LOCAL_ROOT=/var/www/application/csv_inbound_v4
MERIMEN_SFTP_HOST=
MERIMEN_SFTP_PORT=22
MERIMEN_SFTP_USERNAME=
MERIMEN_SFTP_PASSWORD=
MERIMEN_SFTP_INCOMING_DIR=incoming/cases
MERIMEN_SFTP_TEMP_DIR=temp
MERIMEN_SFTP_PROCESSED_DIR=processed/cases
MERIMEN_SFTP_ERROR_DIR=error/cases
MERIMEN_INTERVAL_MS=3600000
MERIMEN_MAX_FILE_BYTES=26214400
```

Never leave `MERIMEN_SFTP_PASSWORD` or the SMTP password in git. `NODE_ENV=production` rejects
`MAIL_TRANSPORT=log`; use the test SMTP sink.

## 6. Prepare the UAT document view (no 149 GB copy)

Use an **overlay** so V4 reads the V3 document volume but writes only to its own upper layer. V3 files remain untouched.
The production docs volume is flat, owner `paandian:paandian`, mode `775`.

```bash
# The V4 process user needs the same group access V3 has.
sudo usermod -aG paandian aasb

sudo mkdir -p /srv/aasb-uat-docs/merged
sudo mkdir -p /mnt/volume_sgp1_01/aasb/uat-overlay/upper
sudo mkdir -p /mnt/volume_sgp1_01/aasb/uat-overlay/work

sudo mount -t overlay overlay \
  -o lowerdir=/mnt/volume_sgp1_01/aasb/docs,upperdir=/mnt/volume_sgp1_01/aasb/uat-overlay/upper,workdir=/mnt/volume_sgp1_01/aasb/uat-overlay/work \
  /srv/aasb-uat-docs/merged
```

If the merged root is not writable for the new upload directories, grant the UAT-only ACL (this copies up the root
metadata; the lower files stay read-only):

```bash
sudo setfacl -m u:aasb:rwx /srv/aasb-uat-docs/merged
```

Persist the mount in `/etc/fstab` so a reboot does not remove the UAT documents:

```fstab
overlay /srv/aasb-uat-docs/merged overlay defaults,x-systemd.requires-mounts-for=/mnt/volume_sgp1_01,lowerdir=/mnt/volume_sgp1_01/aasb/docs,upperdir=/mnt/volume_sgp1_01/aasb/uat-overlay/upper,workdir=/mnt/volume_sgp1_01/aasb/uat-overlay/work 0 0
```

```bash
sudo mount -a
sudo -u aasb test -r /srv/aasb-uat-docs/merged && echo "docs readable"
sudo -u aasb test -w /srv/aasb-uat-docs/merged && echo "docs writable"
```

If the host kernel refuses overlay, use a full copy **only if** `df -h` shows at least 160 GB free:

```bash
sudo cp -a --reflink=auto /mnt/volume_sgp1_01/aasb/docs/. /srv/aasb-uat-docs/merged/
sudo chown -R aasb:aasb /srv/aasb-uat-docs/merged
```

Check `df -h /srv /mnt/volume_sgp1_01` before choosing.

## 7. Create the V4 database and restore the UAT data

```bash
sudo mysql -e "SHOW DATABASES LIKE 'v4';"
```

If `v4` does **not** exist:

```bash
sudo mysql <<'SQL'
CREATE DATABASE v4 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'aasb_app'@'127.0.0.1' IDENTIFIED BY 'REPLACE_WITH_A_LONG_PASSWORD';
GRANT ALL PRIVILEGES ON v4.* TO 'aasb_app'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
```

If `v4` already exists, stop and inspect it before restoring anything. Do not drop or overwrite it blindly.

Restore the signed-off **V4** dump (not the V3 `aasbtech` schema). Use the dump's documented order:

```bash
# Full V4 dump (contains schema): restore first, then apply forward migrations.
mysql -u aasb_app -p v4 < /path/to/v4-uat.sql

# Or data-only dump: run db:deploy first, then load the data.
```

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb pnpm install --frozen-lockfile
sudo -u aasb pnpm db:generate
sudo -u aasb pnpm db:deploy
sudo -u aasb pnpm db:seed
sudo -u aasb pnpm db:check
sudo -u aasb pnpm exec prisma migrate status
```

**Stop and check:**

- every migration is applied, including `20261201120000_merimen_ingest`;
- `pnpm db:check` prints `parity check passed`;
- seed reports **41 permissions / 181 role_permissions**;
- the tenant/branch/phase counts match the dump.

If there is no known UAT account, set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD` once, rerun
`pnpm db:seed`, then remove those lines. Do not leave a seed password in `.env`.

## 8. Nginx and TLS: add a new site, never edit `aasbtech`

### 8.1 Temporary HTTP vhost for the challenge

```bash
sudo mkdir -p /var/www/letsencrypt/.well-known/acme-challenge
sudo chown -R www-data:www-data /var/www/letsencrypt

sudo tee /etc/nginx/sites-available/aasb-v4 >/dev/null <<'EOF'
server {
  listen 80;
  listen [::]:80;
  server_name v4.aasbtech.com;
  root /var/www/letsencrypt;

  location /.well-known/acme-challenge/ {
    try_files $uri =404;
  }

  location / {
    return 503;
  }
}
EOF

sudo ln -sfn /etc/nginx/sites-available/aasb-v4 /etc/nginx/sites-enabled/aasb-v4
sudo nginx -t && sudo systemctl reload nginx
```

### 8.2 Certificate without stopping Nginx

```bash
sudo certbot certonly --webroot -w /var/www/letsencrypt -d v4.aasbtech.com
```

If Certbot asks for an account email, use the existing Certbot account or the owner's address. This does **not** touch
the `aasbtech.com` certificate.

### 8.3 Final V4 site

```bash
sudo cp /var/www/aasbtech-app-v1/deploy/nginx/aasb-staging.conf /etc/nginx/sites-available/aasb-v4
sudo sed -i 's/staging\.example\.com/v4.aasbtech.com/g' /etc/nginx/sites-available/aasb-v4
sudo sed -i 's#alias /mnt/volume_sgp1_01/aasb/docs/#alias /srv/aasb-uat-docs/merged/#' /etc/nginx/sites-available/aasb-v4
sudo nginx -t && sudo systemctl reload nginx
```

The final block must have:

- `server_name v4.aasbtech.com;`
- `root /var/www/aasbtech-app-v1/apps/web/dist;`
- proxy `/api/`, `/healthz` and `/readyz` to `127.0.0.1:8080`;
- `location /internal-docs/` aliased to `/srv/aasb-uat-docs/merged/`;
- `try_files $uri /index.html;` for the SPA.

It must **not** proxy `/` to `do_app` (that is V3) and must not reuse the V3 `aasbtech` server block.

Verify V3 still answers before starting V4:

```bash
curl -fsSI https://aasbtech.com/ | head -n 1
sudo nginx -t
```

## 9. Start V4, health-check, and leave V3 alone

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb pm2 start deploy/ecosystem.config.cjs
sudo -u aasb pm2 save
sudo -u aasb pm2 ls

curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
```

`sudo -u aasb pm2 ls` should show `aasb-api` and `aasb-worker`. V3 has its own PM2 daemon, so check it separately with the
V3 owner's `pm2 ls`; do not use `pm2 restart all`, `pm2 delete all` or `pm2 kill` from either account.

Check the V4 logs:

```bash
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 logs aasb-api --lines 100'
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 logs aasb-worker --lines 100'
```

### 9.1 Reboot registration

After V4 is healthy, save its process list:

```bash
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 save'
```

The `pm2 startup` generator on this host used the system `/usr/lib/node_modules/pm2` and `paandian`'s nvm in PATH.
That is not correct for `aasb`. Write the known-good unit instead:

```bash
sudo tee /etc/systemd/system/pm2-aasb.service >/dev/null <<'EOF'
[Unit]
Description=PM2 process manager for AASB V4 UAT
Documentation=https://pm2.keymetrics.io/
After=network.target

[Service]
Type=forking
User=aasb
LimitNOFILE=infinity
LimitNPROC=infinity
LimitCORE=infinity
Environment=HOME=/home/aasb
Environment=PATH=/home/aasb/.nvm/versions/node/v22.23.4/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
Environment=PM2_HOME=/home/aasb/.pm2
PIDFile=/home/aasb/.pm2/pm2.pid
Restart=on-failure

ExecStart=/home/aasb/.nvm/versions/node/v22.23.4/bin/pm2 resurrect
ExecReload=/home/aasb/.nvm/versions/node/v22.23.4/bin/pm2 reload all
ExecStop=/home/aasb/.nvm/versions/node/v22.23.4/bin/pm2 kill

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable pm2-aasb
```

To prove it resurrects cleanly, stop the current V4 daemon (this briefly takes V4 down), then start the unit:

```bash
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 kill'
sudo systemctl start pm2-aasb
systemctl status pm2-aasb --no-pager
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 ls'
```

Verify the unit and V4:

```bash
systemctl cat pm2-aasb | grep -E 'ExecStart|Environment=PATH'
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
```

The overlay is already persisted in `/etc/fstab`. Do not reboot until the service is enabled, active, and resurrects
both V4 apps.

## UAT mail sink and tester access

Mailpit is installed on the host as a systemd service. It listens only on loopback:

- SMTP: `127.0.0.1:1025`
- Web inbox: `127.0.0.1:8025`
- Service: `mailpit.service` (enabled, survives reboot)
- State: `/home/aasb/mailpit.db`

There is **no Mailpit login**. It is safe only because it is bound to loopback; never expose 8025 through Nginx, UFW or
the firewall. Tester access is an SSH tunnel:

```bash
ssh -N -L 8025:127.0.0.1:8025 paandian@152.42.220.232
```

Then open `http://localhost:8025`. If local port 8025 is busy, use `-L 18025:127.0.0.1:8025` and open
`http://localhost:18025`.

Tester machines, whether the laptop or the office PC, do not run the V4 app locally. They use
`https://v4.aasbtech.com` and the SSH tunnel only for the Mailpit inbox. The laptop is used for the repository and the
CI artifact, not as a second deployment host.

Useful laptop checks once the site is live:

```powershell
nslookup v4.aasbtech.com
curl.exe -I https://v4.aasbtech.com
curl.exe -I https://aasbtech.com
```

The UAT super-admin is `paandian.uat@aasbtech.com`. Its generated password is stored on the host at
`/home/aasb/.uat_admin_pass`; retrieve it with `sudo -u aasb cat /home/aasb/.uat_admin_pass` and change it after the
first sign-in. Create the manager/clerk UAT users from Admin → Users once the app is running.

## 10. UAT safety settings

Sign in as the UAT admin, then set **Admin -> System -> Settings -> Scheduled jobs**:

| Setting                   | UAT value |
| ------------------------- | --------- |
| `jobs.claims.enabled`     | **false** |
| `jobs.tat_alerts.enabled` | false     |
| `jobs.merimen.enabled`    | false     |

`jobs.claims.enabled` defaults on; UAT must switch it off. The email outbox may stay on because SMTP points at the test
sink. V3 keeps its own TAT and Merimen schedules.

## 11. Merimen shadow run (no live SFTP)

V4 uses a separate folder. V3 continues to own the live inbox.

```bash
sudo install -d -o aasb -g aasb \
  /var/www/application/csv_inbound_v4/incoming/cases \
  /var/www/application/csv_inbound_v4/temp \
  /var/www/application/csv_inbound_v4/processed/cases \
  /var/www/application/csv_inbound_v4/error/cases

# Copy one controlled sample CSV from the laptop/host, never from the live V3 inbox.
sudo -u aasb cp /path/to/sample.csv /var/www/application/csv_inbound_v4/incoming/cases/
sudo -u aasb chown aasb:aasb /var/www/application/csv_inbound_v4/incoming/cases/sample.csv

cd /var/www/aasbtech-app-v1
sudo -u aasb pnpm merimen:once
sudo -u aasb pnpm merimen:housekeeping
```

`merimen:once` forces one local ingest even though `MERIMEN_ENABLED=false`; it does not open SFTP because
`MERIMEN_SOURCE=local`. Verify:

- a batch and the expected rows appear at `/integrations`;
- the file moved to `processed/cases` (or `error/cases` with a readable error);
- a re-send does not duplicate rows;
- a manager or clerk can open Integrations; Admin stays hidden;
- approving one row creates/links a casefile correctly.

Do not run `merimen:housekeeping -- --apply` until the preview is reviewed. Do not connect V4 to the real Merimen SFTP
today.

## 12. Smoke test

```bash
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
```

Browser:

1. Sign in as the UAT admin, reload, sign out, sign in again.
2. Confirm `/welcome` is the landing page and the TAT dialog is acknowledgement-only.
3. Open `/casefiles`, `/my-tasks`, `/listing`, `/reports`, `/claims`, `/profile`, `/director`, `/integrations`.
4. Download a document and compare its hash with the UAT source file.
5. Request a password reset and confirm it arrives only at the test sink.
6. Check `pm2 logs` and `/readyz` after the smoke test.

Run the UAT matrix in **§13** with at least adjuster, manager and clerk users.

## 13. UAT matrix

- Casefile list, filters, TAT colours, detail and activity.
- One transition per stage, branch handoff and acceptance.
- Document upload/download/hash and claim attachment upload.
- My Tasks bulk accept and per-row results.
- Fraud status change with a required remark, plus the read-only view.
- Listing drill-down; Director totals against the compliance reports.
- Monthly claims current/active/pending, Section A/B/C, PDF.
- One reports workbook and its totals.
- Profile edit/avatar/password/MFA.
- Merimen shadow: batch, row review, approve/create, duplicate skip, error file.
- Session reload, sign-out, password reset, worker send to the test sink.

## 14. Rollback

- **Bad V4 build:** restore the three `dist` folders from `/var/backups/aasb/<stamp>` and reload PM2.
- **Bad V4 site:** remove `/etc/nginx/sites-enabled/aasb-v4`, `sudo nginx -t && sudo systemctl reload nginx`.
- **Stop V4:** `sudo -u aasb pm2 stop aasb-api aasb-worker`; do not touch V3.
- **Bad V4 data:** restore the pre-release `v4` dump. Migrations are forward-only; never edit an applied migration.
- **Documents:** unmount `/srv/aasb-uat-docs/merged`; the production lower layer was never modified.
- **V3:** no action. V3's Nginx file, PM2 process, schema, inbox and document volume are untouched.

## 15. Go/no-go

- [ ] DNS `v4` resolves to `152.42.220.232`; `aasbtech.com` still resolves and serves V3.
- [ ] Certificate issued for `v4.aasbtech.com`; `nginx -t` passes.
- [ ] V4 directory and artifact are from `a71e284`; V3's own PM2 list and `aasb`'s V4 PM2 list are separate and both healthy.
- [ ] `v4` schema restored; migrations applied; seed **41 / 181**; `db:check` passed.
- [ ] `.env` points to `v4`, the overlay docs and the SMTP test sink; no secrets in git.
- [ ] `jobs.claims.enabled`, `jobs.tat_alerts.enabled`, `jobs.merimen.enabled` are false.
- [x] Merimen shadow run passes; no live SFTP connection (verified 2026-12-02: 1 row, re-send skipped, housekeeping 0).
- [x] Manager and clerk can open Integrations; Admin is hidden; manager approval creates the casefile (verified
      2026-12-02, row #172 / `UAT-CLAIM-0001`).
- [ ] `/healthz`, `/readyz`, sign-in, reload, sign-out and the smoke matrix pass.
- [x] Overlay remounts from fstab; `pm2-aasb` is enabled and `pm2 save` has run; V4 survives a reboot
      (verified 2026-12-02).

## 16. Reboot night checklist (owner, laptop)

Run the pre-check **before** rebooting:

```bash
systemctl is-enabled pm2-paandian pm2-aasb mailpit
sudo -u paandian -H bash -lc 'source ~/.nvm/nvm.sh && pm2 ls'
v4pm2 ls
findmnt /srv/aasb-uat-docs/merged
curl -fsSI https://aasbtech.com/ | head -n 1
curl -fsS https://v4.aasbtech.com/readyz
```

Expected: both PM2 units enabled, V3 shows `aasbtech-20260808`, V4 shows `aasb-api` and `aasb-worker`, the overlay is
mounted, and both sites answer.

Reboot:

```bash
sudo reboot
```

Reconnect as `paandian` and run the post-reboot checks:

```bash
ssh paandian@aasbtech.com

findmnt /srv/aasb-uat-docs/merged
systemctl is-active nginx mysql mailpit pm2-paandian pm2-aasb
systemctl status nginx mysql mailpit pm2-paandian pm2-aasb --no-pager

sudo -u paandian -H bash -lc 'source ~/.nvm/nvm.sh && pm2 ls'
v4pm2 ls

curl -fsSI https://aasbtech.com/ | head -n 1
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
```

If V3 is down:

```bash
sudo journalctl -u pm2-paandian -n 100 --no-pager
sudo systemctl restart pm2-paandian
sudo -u paandian -H bash -lc 'source ~/.nvm/nvm.sh && pm2 ls'
sudo ss -ltnp | grep 8090
```

If V4 is down:

```bash
systemctl status pm2-aasb --no-pager
v4pm2 ls
v4pm2 logs aasb-api
sudo systemctl restart pm2-aasb
```

If the overlay is missing:

```bash
sudo mount -a
findmnt /srv/aasb-uat-docs/merged
sudo journalctl -xe | tail -50
```

Do not modify the V3 Nginx file, the `aasbtech` schema, the production document volume, or the live Merimen folder while
recovering.

## 17. After the reboot passes

1. Merimen shadow run using the synthetic sample in `docs/fixtures/merimen-uat-sample.csv` — **passed 2026-12-02**:
   1 batch / 1 row, the re-send skipped 1, housekeeping dry run 0.
2. Create UAT adjuster/manager/clerk users from Admin -> Users.
3. Manager/clerk review checks: Integrations visible, Admin hidden, manager approves the pending shadow row, clerk opens
   the approved row — **passed 2026-12-02** (row #172, `UAT-CLAIM-0001`, audit recorded).
4. Run the UAT matrix and record totals/console errors.
5. Only after that, test the real Merimen SFTP connection with the owner present.

Merimen shadow commands:

```bash
sudo install -d -o aasb -g aasb \
  /var/www/application/csv_inbound_v4/incoming/cases \
  /var/www/application/csv_inbound_v4/temp \
  /var/www/application/csv_inbound_v4/processed/cases \
  /var/www/application/csv_inbound_v4/error/cases

# from the laptop, in the repository root
scp docs/fixtures/merimen-uat-sample.csv \
  paandian@152.42.220.232:/tmp/merimen-uat-sample.csv

# on the host
sudo mv /tmp/merimen-uat-sample.csv \
  /var/www/application/csv_inbound_v4/incoming/cases/
sudo chown aasb:aasb \
  /var/www/application/csv_inbound_v4/incoming/cases/merimen-uat-sample.csv

cd /var/www/aasbtech-app-v1
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm merimen:once'
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm merimen:housekeeping'
```

Then open `/integrations` as the UAT admin, verify the batch/row, and approve one row. Re-run `merimen:once` to prove the
idempotency key skips the re-sent file. Do not point V4 at the live `csv_inbound` folder or open the real SFTP connection
during this shadow run.
