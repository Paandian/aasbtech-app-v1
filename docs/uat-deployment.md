# UAT deployment runbook - `v4.aasbtech.com`

**Status:** Merimen V4 parity is implemented locally; the first run is manual, with the owner operating SSH on the
shared V3 host; the agent does not connect to the server. After Merimen is signed off and CI is green, confirm the agreed
window, the V4 dump, the document copy and the SMTP test sink, then follow §5-11.

This runbook is the short, release-specific companion to **`docs/deployment.md`** (host setup and every-release steps)
and **`docs/migration-plan.md`** §6 (UAT safety rules). Follow those documents for the underlying commands; this page
records what is specific to the current release and what must be true before UAT starts.

## 0. Shared-host safety

UAT runs on the same host as V3. Keep the two systems separate:

|              | V3 (live)                                | V4 UAT                     |
| ------------ | ---------------------------------------- | -------------------------- |
| Directory    | `/var/www/application/aasbtech-20260808` | `/var/www/aasbtech-app-v1` |
| PM2          | `aasbtech-20260808`                      | `aasb-api`, `aasb-worker`  |
| MySQL schema | `aasbtech`                               | `v4`                       |
| Port         | 8090                                     | 8080                       |
| Public host  | `aasbtech.com`                           | `v4.aasbtech.com`          |
| Documents    | production volume                        | **UAT copy**               |

- Never run `db:reset`, `migrate-v3:reset`, `migrate-v3`, or the authoring `db:migration` commands on this host.
- Do not change the global MySQL time zone; V4 pins `+00:00` on its own connections.
- Do not stop Nginx or MySQL to issue the certificate; use the Nginx certbot plugin in §6.2.
- `DOCS_ROOT` is writable by V4. Point it at the UAT copy, never the production volume.
- Keep the PM2 names distinct; `pm2 save` will retain both V3 and V4.

## 1. Release to deploy

| Item              | Value                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| Code commit       | latest green `main`; the runtime changes in this batch are the shell/breadcrumb fixes                            |
| Gates             | 499 API + 58 web + 4 Playwright; typecheck, lint, Prettier, both builds                                          |
| Latest migrations | `20261130120000_casefile_fraud_status`, `20261130130000_user_tat_alerts_toggle` (plus pending claims migrations) |
| Seed after deploy | **41 permissions / 177 role_permissions**                                                                        |
| Artifact          | the green CI `build` artifact from the same `origin/main` commit                                                 |
| Public URL        | `https://v4.aasbtech.com` (apex stays on V3)                                                                     |

Take the artifact from the green `CI` run for the release commit. Do not mix an artifact with a different `REF`.

## 2. Inputs still needed

1. **Host** — the existing V3 host, already accessible to the owner; confirm DNS and sudo access for Nginx/PM2/MySQL.
2. **DNS** — `v4.aasbtech.com` `A` record pointing at the host before certbot runs.
3. **Data** — the signed-off **V4** dump for `v4` (not the raw V3 `aasbtech` schema) and the matching document tree.
4. **Documents** — a UAT copy/reflink of the V4 document volume. V4 writes avatars, claim attachments and new uploads
   under `DOCS_ROOT`, so it must **never** point at the production documents volume.
5. **Email** — SMTP credentials to a **test inbox or redirect/allowlist**. `NODE_ENV=production` requires
   `MAIL_TRANSPORT=smtp`; `log` is rejected at boot.
6. **Window** — a quiet period for the load and smoke test, plus the UAT users/roles who will sign off.

## 3. Pre-flight (laptop)

```bash
git fetch origin
git checkout <release-commit>
pnpm install --frozen-lockfile
pnpm db:generate
pnpm typecheck
pnpm lint
pnpm format:check
pnpm --filter @aasb/api test
pnpm --filter @aasb/web test
pnpm build
```

- Confirm the CI run for the commit is green and download its `build` artifact.
- Confirm `prisma/migrations` contains both migrations in §1.
- Run `pnpm db:seed` locally once and confirm **41 / 177**.
- Take a fresh `v4` dump and manifest if the UAT restore source is older than the release.
- If the UAT database uses a production-derived dump, record its timestamp and row counts next to the UAT sign-off.

## 4. Server pre-flight

Use `docs/deployment.md` §1-2 for packages, MySQL settings, the `aasb` user and the checkout. Release-specific checks:

```bash
# .env copied from deploy/staging.env.example, chmod 600
grep -E '^(NODE_ENV|API_HOST|APP_WEB_URL|MAIL_TRANSPORT|DOCS_ROOT|DOCS_ACCEL_PREFIX)=' .env
# expect NODE_ENV=production, API_HOST=127.0.0.1, APP_WEB_URL=https://v4.aasbtech.com,
# MAIL_TRANSPORT=smtp, and DOCS_ROOT/DOCS_ACCEL_PREFIX pointing at the UAT document copy.
```

- `DOCS_ROOT` is the writable root; `DOCS_ACCEL_PREFIX` is the Nginx internal location. Update the
  `alias` in `deploy/nginx/aasb-staging.conf` to the **UAT** document copy, not the production volume.
- `DATABASE_URL` points at the `v4` schema and the dedicated `aasb_app` user.
- Generate `JWT_SECRET` and `APP_ENCRYPTION_KEY` **on the server**; never copy them from a laptop.
- Do not leave `SEED_ADMIN_*` in `.env` after the first seed.
- `ufw` allows only 22/80/443; MySQL listens on `127.0.0.1`.
- Confirm free disk for the document copy, the dump and the build backups. The production volume is 149 GB; a reflink
  copy on the same filesystem is the cheap option, a full copy needs that much free space.

## 5. Load the database

Choose one source and record it in the UAT log:

- **Restored V4 dump (preferred):** create `v4`, restore the signed-off dump, then run the forward migrations.
- **Fresh ETL:** run the Stage 1/2 migration scripts against `v3_raw` into `v4` (only if the dump is unavailable).

```bash
sudo -u aasb pnpm install --frozen-lockfile
sudo -u aasb pnpm db:generate
sudo -u aasb pnpm db:deploy
sudo -u aasb pnpm db:seed
sudo -u aasb pnpm db:check
sudo -u aasb pnpm exec prisma migrate status
```

Expected: every migration applied, `parity check passed`, **41 permissions / 177 role_permissions**, 12 roles, 9 phases.
Create the first UAT sign-in account with `SEED_ADMIN_*` only for the seed run, then remove those lines.

## 6. Manual first run (recommended for UAT)

Do the first UAT release by hand so every step is visible. Use `scripts/deploy/release.sh` only after this run is
comfortable; it performs the same overlay, migrations, seed and health check.

### 6.1 Prove V3 is healthy first

```bash
pm2 ls
curl -fsS https://aasbtech.com/ >/dev/null && echo "V3 is up"
```

V3 stays on `/var/www/application/aasbtech-20260808`, PM2 `aasbtech-20260808`, port 8090 and schema `aasbtech`. Do not
stop Nginx or MySQL for this release. Do not touch the `aasbtech` schema.

### 6.2 Certificate without stopping Nginx

`deploy`'s standalone certbot example stops Nginx, which would take V3 down. On this shared host use the Nginx plugin:

```bash
sudo apt install -y python3-certbot-nginx
sudo certbot certonly --nginx -d v4.aasbtech.com
```

If certbot cannot find a matching server block yet, use a temporary HTTP-01 webroot on port 80 instead of
`--standalone`; do not stop Nginx. Install the final site block after the certificate exists.

### 6.3 Check out the release

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb git fetch --prune origin
sudo -u aasb git checkout --force origin/main
```

If the directory does not exist yet, clone the repository there first and copy `.env` from
`deploy/staging.env.example`, then complete §4.

### 6.4 Put the CI artifact in place

```bash
# laptop, with the artefact from the green CI run for the same origin/main commit
gh run download <run-id> -n build -D build-artifact
scp -r build-artifact aasb@<host>:/tmp/aasb-build
```

Back up the previous build, then overlay the three `dist` folders:

```bash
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

### 6.5 Install and migrate

```bash
sudo -u aasb pnpm install --frozen-lockfile
sudo -u aasb pnpm db:generate
```

Restore the signed-off V4 dump **before** `db:deploy` if it contains the schema; if it is data-only, run `db:deploy`
first and then load it. Then:

```bash
sudo -u aasb pnpm db:deploy
sudo -u aasb pnpm db:seed
sudo -u aasb pnpm db:check
sudo -u aasb pnpm exec prisma migrate status
```

**Stop and check:** every migration applied, `parity check passed`, **41 permissions / 177 role_permissions**, and the
tenant/branch/phase counts match the dump. Do not continue on a failed migration.

### 6.6 Document root and Nginx

Point `DOCS_ROOT` and the Nginx `alias` at the UAT copy, never the production volume. Edit the copied site:

```bash
sudo cp deploy/nginx/aasb-staging.conf /etc/nginx/sites-available/aasb-v4
sudo sed -i 's/staging\.example\.com/v4.aasbtech.com/g' /etc/nginx/sites-available/aasb-v4
sudo sed -i 's#alias /mnt/volume_sgp1_01/aasb/docs/#alias /var/www/aasb-uat-docs/#' /etc/nginx/sites-available/aasb-v4
sudo ln -s /etc/nginx/sites-available/aasb-v4 /etc/nginx/sites-enabled/aasb-v4
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t` must pass before the reload. This does not restart V3.

### 6.7 Start V4 and smoke-test

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb pm2 start deploy/ecosystem.config.cjs
sudo -u aasb pm2 save
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
```

`pm2 ls` should now show V3's process plus `aasb-api` and `aasb-worker`. If `readyz` fails, stop here and check
`pm2 logs aasb-api --lines 100` and `.env` before changing anything.

### 6.8 After the manual run is comfortable

Use the automated release path for subsequent releases:

```bash
ARTIFACT_DIR=/tmp/aasb-build REF=origin/main bash scripts/deploy/release.sh
```

The script keeps the same safety order, backs up `dist`, runs `db:deploy` / `db:seed` / `db:check`, reloads PM2 and
polls `/readyz`. The `REF` must be the same commit as the artifact; later docs-only commits are not part of the runtime
release.

## 7. UAT safety settings (immediately after the release)

Set these in **Admin → System → Settings → Scheduled jobs**, then verify the row in `setting`:

| Setting                   | UAT value | Why                                                     |
| ------------------------- | --------- | ------------------------------------------------------- |
| `jobs.claims.enabled`     | **false** | Freezes automatic 1/6/9/13 claim transitions during UAT |
| `jobs.tat_alerts.enabled` | false     | V3 still sends the real 00:01 TAT alerts                |
| `jobs.merimen.enabled`    | false     | V3 still consumes the production SFTP inbox             |

`jobs.claims.enabled` defaults to **true** so production behaviour does not change on deploy. UAT must switch it off;
the claims screen and worker both honour it. Email stays on, but SMTP is redirected to the test sink.

There is no manual "run claims calendar" admin button yet, so test the calendar by temporarily enabling the switch in a
controlled window, observing the transition, then turning it off again.

## 8. Smoke test

```bash
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
```

Then in the browser:

1. Sign in as the UAT super admin, reload, sign out; sign in again and confirm the session survives a reload.
2. Confirm `/welcome` is the landing page, the TAT dialog is acknowledgement-only, and **Show alerts** does not change
   the saved login-alert preference.
3. Open `/casefiles`, `/my-tasks`, `/listing`, `/reports`, `/claims`, `/profile` and `/director`.
4. Confirm the workspace side nav, the icon top bar and the mobile drawer; no 404s on nested routes.
5. Sign in as a manager and a clerk: **Integrations** appears in the workspace nav and top bar, `/integrations` opens,
   and **Admin** does not appear. Sign in as an admin and confirm both the Admin area and Integrations still work.
6. Open a casefile, download a document and compare its hash with the source file.
7. Request a password reset and confirm it arrives only at the test sink.
8. Check `pm2 logs aasb-api` and `pm2 logs aasb-worker` for errors, and `/readyz` for the database.

## 9. UAT matrix

Run with at least three real roles (adjuster, manager, clerk) and a director/admin for the dashboard:

- Casefile list, filters, TAT colours, detail, activity.
- One transition per stage, including branch handoff and acceptance.
- Document upload, download and hash; claim attachment upload.
- My Tasks bulk accept and per-row results.
- Fraud status change with the required remark, and the read-only view for an unauthorised reader.
- Listing drill-down into the queue, with the stage filter preserved.
- Director cards/tables against the compliance report totals for the same period.
- Monthly claims: current/active/pending lists, Section A/B/C totals, PDF report.
- Reports: one report plus its `.xlsx` totals.
- Profile: edit, avatar replace/remove, password change, MFA enrolment.
- Session reload, sign-out, password reset via the test inbox, worker send to the test inbox.

Record total mismatches, console errors and any missing data against the dump timestamp.

## 10. Rollback

- **Bad build:** restore the three `dist` folders from the backup printed by `release.sh`, then
  `pm2 startOrReload deploy/ecosystem.config.cjs`.
- **Bad migration/data:** restore the pre-release `v4` dump and document manifest, then deploy the previous build.
  Migrations are forward-only; never edit an applied migration.
- UAT is isolated from V3 (separate schema, port, document copy, SMTP sink), so a UAT rollback never touches V3.

## 11. Go/no-go for UAT

- [ ] CI green on the release commit; artifact downloaded from that run.
- [ ] Host, DNS and certificate ready; `v4.aasbtech.com` resolves to the host.
- [ ] V4 dump and matching document copy loaded; timestamps recorded.
- [ ] `db:deploy`, `db:seed`, `db:check` clean; 41 / 181.
- [ ] `jobs.claims.enabled`, `jobs.tat_alerts.enabled`, `jobs.merimen.enabled` false.
- [ ] SMTP redirect verified; no real recipients.
- [ ] `/healthz`, `/readyz`, sign-in, reload and sign-out pass.
- [ ] UAT users and the three-role matrix are agreed with the business owner.
- [ ] Rollback backup path and the pre-release dump recorded in the UAT log.
