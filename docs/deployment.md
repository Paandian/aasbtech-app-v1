# Deployment — staging and production

One Ubuntu host runs MySQL, the API, the worker and Nginx. The SPA is static files; the API listens on
`127.0.0.1:8080`; Nginx terminates TLS and proxies `/api`, `/healthz` and `/readyz`. The release-specific UAT checklist
is **`docs/uat-deployment.md`**.

```text
browser --TLS--> Nginx --/api, /healthz, /readyz--> Express (127.0.0.1:8080)
                   +-- static files: /var/www/aasbtech-app-v1/apps/web/dist

worker (PM2, one instance) --> MySQL outbox --> SMTP
```

The repository is checked out at `/var/www/aasbtech-app-v1`; releases overlay the CI-built `dist` folders, so the
JavaScript that passed CI is what runs. Migrations are forward-only.

**Coexisting with V3.** On this host V3 currently serves from `/var/www/application/aasbtech/app/views` on
`aasbtech.com`, with its backend `do_app` on `127.0.0.1:8090`, its own PM2 process and MySQL schema `aasbtech`. Confirm
the actual release/PM2 name with `pm2 ls`; do not move or restart it. V4 runs from `/var/www/aasbtech-app-v1`, uses the
`v4` schema, API port 8080, and is exposed as `v4.aasbtech.com` until the cutover. Do not send V4 email to real
recipients or enable claim jobs during UAT; use a test SMTP sink and keep the claims job off. Do not point V4 Merimen at
the live V3 incoming folder; UAT uses the shadow folder and permission plan in **`docs/merimen-v4.md`**. The full stages,
safety switches and cutover timeline are in **`docs/migration-plan.md`**.

## 0. Runtime isolation and reboot (confirmed 2026-12-01)

V3 and V4 use separate Node and PM2 installations on the same host:

|            | V3                                           | V4                                             |
| ---------- | -------------------------------------------- | ---------------------------------------------- |
| OS user    | `paandian`                                   | `aasb`                                         |
| Node       | nvm `v22.23.4` under `/home/paandian/.nvm`   | nvm `v22.23.4` under `/home/aasb/.nvm`         |
| pnpm       | V3's own toolchain                           | corepack `pnpm@12.23.0`                        |
| PM2 daemon | `paandian`'s daemon, app `aasbtech-20260808` | `aasb`'s daemon, apps `aasb-api`/`aasb-worker` |
| API port   | 8090                                         | 8080                                           |

- `/usr/bin/node` is **v18** and must not be used by V4. Although the `aasb` profile files source nvm,
  `sudo -u aasb -H bash -lc '...'` still resolved `/usr/bin/node` on this host. **Always prefix V4 commands with
  `source ~/.nvm/nvm.sh`**, or use an absolute nvm binary. Verify with `which node` (it must show
  `/home/aasb/.nvm/versions/node/v22.23.4/bin/node`).
- PM2 daemons are per OS user. `pm2 ls` as `paandian` does not show `aasb`'s apps and vice versa. Never use
  `pm2 restart all`, `pm2 delete all` or `pm2 kill` across accounts.
- **V3 reboot:** `pm2-paandian.service` is the V3 supervisor. On 2026-12-01 it was enabled but inactive because V3's
  PM2 daemon had been started manually; the dump must be saved and the unit PATH must put
  `/home/paandian/.nvm/versions/node/v22.23.4/bin` first. `pm2-root.service` was enabled but empty and should be
  disabled. After a reboot, verify V3 with the `paandian` `pm2 ls` and `https://aasbtech.com` before trusting it.
- **V4 reboot:** `pm2-aasb.service` is the V4 supervisor. Its known-good unit uses
  `ExecStart=/home/aasb/.nvm/versions/node/v22.23.4/bin/pm2 resurrect`, the `aasb` nvm PATH and
  `PM2_HOME=/home/aasb/.pm2`. Verify it with `systemctl status pm2-aasb`, `v4pm2 ls`, and the V4 health endpoints.
- **Reboot:** the UAT documents overlay is persisted in `/etc/fstab` with
  `x-systemd.requires-mounts-for=/mnt/volume_sgp1_01` so it cannot mount before the volume. V4 is only reboot-safe after
  its PM2 apps are started, `pm2 save` is run as `aasb`, and the `pm2-aasb` systemd unit is installed. The generated
  unit must point at `aasb`'s nvm PM2 and PATH, not `/usr/lib/node_modules/pm2` or `paandian`'s nvm; otherwise the
  service starts under the wrong Node or remains inactive. The known-good unit is:
  `ExecStart=/home/aasb/.nvm/versions/node/v22.23.4/bin/pm2 resurrect` with
  `Environment=PATH=/home/aasb/.nvm/versions/node/v22.23.4/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`
  and `Environment=PM2_HOME=/home/aasb/.pm2`. Verify `systemctl is-enabled pm2-aasb`, `systemctl status pm2-aasb`,
  `systemctl cat pm2-aasb`, and the V4 health endpoints. V3 keeps its own existing PM2 startup. A real reboot test still
  needs a maintenance window because it interrupts V3.
- After a reboot verify, in this order:
  `findmnt /srv/aasb-uat-docs/merged`, `sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 ls'`, the V3 owner's
  `pm2 ls`, `curl -fsS https://v4.aasbtech.com/readyz`, `curl -fsSI https://aasbtech.com/`.

## 0.1 Who runs what

- **SSH only as `paandian`.** `aasb` is a service account with no password and no SSH login. Do not enable SSH or set a
  password for it. From `paandian`, use `sudo -u aasb ...` for V4 commands.
- **V3** runs under `paandian`: `pm2 ls`, `pm2 logs ...` as `paandian`.
- **V4** runs under `aasb` in a separate PM2 daemon. Use:
  `sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 ls'`.
- **System services** (`nginx`, `mysql`, `mailpit`, `pm2-aasb`) are managed with `sudo systemctl ...` as `paandian`.
- **V4 files** are owned by `aasb`; edit them with `sudo -u aasb nano ...`, never by changing ownership to `paandian`.
- `pm2 ls` as `paandian` never shows V4, and `pm2 ls` as `aasb` never shows V3. This is intentional.

Optional convenience wrapper for V4 PM2 (create once):

```bash
sudo tee /usr/local/bin/v4pm2 >/dev/null <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
exec sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && exec pm2 "$@"' bash "$@"
EOF
sudo chmod 755 /usr/local/bin/v4pm2
```

Then `v4pm2 ls`, `v4pm2 logs aasb-api`, `v4pm2 restart aasb-api aasb-worker`.

## 1. Prerequisites

- Ubuntu LTS, a DNS `A` record for the staging host, ports 22/80/443 open.
- Node 22, pnpm (corepack), PM2, Nginx, certbot, MySQL 8, git, curl.
- A MySQL 8 server with production defaults: `utf8mb4_0900_ai_ci`, `+00:00`, strict mode,
  `lower_case_table_names=0`.

```bash
sudo apt update
sudo apt install -y nginx mysql-server git curl certbot unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo corepack enable
sudo npm install -g pm2
```

MySQL settings (`/etc/mysql/mysql.conf.d/mysqld.cnf`):

```ini
[mysqld]
bind-address = 127.0.0.1
default-time-zone = '+00:00'
character-set-server = utf8mb4
collation-server = utf8mb4_0900_ai_ci
lower_case_table_names = 0
```

`sudo systemctl restart mysql`, then create the database and a dedicated user (not root):

```sql
CREATE DATABASE v4 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'aasb_app'@'127.0.0.1' IDENTIFIED BY 'REPLACE_WITH_A_LONG_PASSWORD';
GRANT ALL PRIVILEGES ON v4.* TO 'aasb_app'@'127.0.0.1';
```

**Time zone:** the shared V3 instance runs `SYSTEM` / `+08`. Do not change the global time zone while V3 is live;
V4 pins `time_zone='+00:00'` on every connection in `apps/api/src/db/connection.ts`, which is why `pnpm db:check` reports
`+00:00` even on this server. The ETL must do the same and convert V3's `DATETIME` from `+08` explicitly.

The spec's migration SQL uses the schema name `v4`; local development and CI use `aasbtech_app_v1`. The name is only
`DATABASE_URL` plus the ETL's target-schema argument; keep them in step. If you rename one, rename both.

## 2. First-time setup

Run application commands as the `aasb` user, not root.

```bash
sudo adduser --system --group --home /home/aasb --shell /bin/bash aasb
sudo mkdir -p /var/www/aasbtech-app-v1 /var/backups/aasb
sudo chown -R aasb:aasb /var/www/aasbtech-app-v1 /var/backups/aasb

sudo -u aasb git clone https://github.com/Paandian/aasbtech-app-v1.git /var/www/aasbtech-app-v1
cd /var/www/aasbtech-app-v1

sudo -u aasb cp deploy/staging.env.example .env
sudo -u aasb chmod 600 .env
```

The V4 process user also needs read access to the V3 document volume. Do not copy 149 GB; grant a read-only group
membership (the runbook for that is in `docs/migration-plan.md`). For Merimen, `aasb` needs read/write/rename on the
CSV `incoming`, `temp`, `processed` and `error` directories; keep `adjmeri:sftp_users` ownership and use group/ACL
access as described in **`docs/merimen-v4.md`**.

Edit `.env`:

- `DATABASE_URL` with the `aasb_app` password, pointing at `v4`;
- `API_HOST=127.0.0.1` so only Nginx reaches the API;
- `JWT_SECRET` from `openssl rand -base64 48`;
- `APP_ENCRYPTION_KEY` from `openssl rand -base64 32` (exactly 32 bytes after decoding);
- `APP_WEB_URL=https://<your-domain>`;
- the SMTP block for the provider (UAT: SMTP pointed at a test inbox or a redirect/allowlist; `log` is rejected when
  `NODE_ENV=production`);
- the Merimen block for UAT (keep `MERIMEN_ENABLED=false` until the shadow run is ready):

  ```dotenv
  MERIMEN_ENABLED="false"
  MERIMEN_SOURCE="local"                 # switch to sftp for the UAT smoke test
  MERIMEN_LOCAL_ROOT="/var/www/application/csv_inbound_v4"
  MERIMEN_SFTP_HOST=""
  MERIMEN_SFTP_PORT="22"
  MERIMEN_SFTP_USERNAME=""
  MERIMEN_SFTP_PASSWORD=""
  MERIMEN_SFTP_INCOMING_DIR="incoming/cases"
  MERIMEN_SFTP_TEMP_DIR="temp"
  MERIMEN_SFTP_PROCESSED_DIR="processed/cases"
  MERIMEN_SFTP_ERROR_DIR="error/cases"
  MERIMEN_INTERVAL_MS="3600000"
  MERIMEN_MAX_FILE_BYTES="26214400"
  ```

  `MERIMEN_SOURCE=local` keeps the first shadow run entirely on the host folder and never opens an SFTP connection. The
  one-shot checks are `sudo -u aasb pnpm merimen:once` and the non-destructive
  `sudo -u aasb pnpm merimen:housekeeping` (add `-- --apply` only when the preview is correct).

Install, migrate, seed and prove the server shape:

```bash
sudo -u aasb pnpm install --frozen-lockfile
sudo -u aasb pnpm db:generate
sudo -u aasb pnpm db:deploy
sudo -u aasb pnpm db:seed
sudo -u aasb pnpm db:check        # must print "parity check passed"
```

`pnpm db:seed` creates reference data. To create the first sign-in account, set `SEED_ADMIN_EMAIL`,
`SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD` in `.env` once, run `pnpm db:seed`, then remove those three lines. Do
not leave a seed password on the server.

Start the processes and make them survive a reboot:

```bash
sudo -u aasb pm2 start deploy/ecosystem.config.cjs
sudo -u aasb pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u aasb --hp /home/aasb
```

Nginx and TLS on the shared V3 host: **do not stop Nginx and do not use `--standalone`.** Add a temporary HTTP vhost
for `v4.aasbtech.com`, issue the certificate with the webroot method, then install the final site. The complete
copy-paste sequence, including the UAT document overlay, is in **`docs/uat-deployment.md` §8**. Create a new
`/etc/nginx/sites-available/aasb-v4`; never edit the live `aasbtech` site.

```bash
# After DNS points v4 at this host and the temporary HTTP vhost is live:
sudo certbot certonly --webroot -w /var/www/letsencrypt -d v4.aasbtech.com

sudo cp deploy/nginx/aasb-staging.conf /etc/nginx/sites-available/aasb-v4
sudo sed -i 's/staging\.example\.com/v4.aasbtech.com/g' /etc/nginx/sites-available/aasb-v4
sudo sed -i 's#alias /mnt/volume_sgp1_01/aasb/docs/#alias /srv/aasb-uat-docs/merged/#' /etc/nginx/sites-available/aasb-v4
sudo ln -sfn /etc/nginx/sites-available/aasb-v4 /etc/nginx/sites-enabled/aasb-v4
sudo nginx -t && sudo systemctl reload nginx
```

Smoke test:

```bash
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
# sign in at https://v4.aasbtech.com/login, reload the page, sign out
```

## 3. Every release

CI uploads one artifact named `build` containing `apps/api/dist`, `apps/web/dist` and `packages/contracts/dist`. Get the
artifact from the green run for the commit you are releasing, and put it on the server:

```bash
# on the laptop, with the GitHub CLI
gh run download <run-id> -n build -D build-artifact
scp -r build-artifact aasb@<host>:/tmp/aasb-build
```

Then, on the server:

```bash
cd /var/www/aasbtech-app-v1
ARTIFACT_DIR=/tmp/aasb-build REF=origin/main bash scripts/deploy/release.sh
```

The script:

1. fetches/checks out `REF`, installs dependencies and generates the Prisma client;
2. backs up the current `dist` folders to `/var/backups/aasb/<timestamp>`;
3. overlays the artifact;
4. runs `pnpm db:deploy`, `pnpm db:seed` and `pnpm db:check`;
5. reloads PM2, then polls `/readyz` for 30 seconds;
6. restores the previous `dist` and reloads if the health check fails.

The artifact and `REF` must be the same commit. Keep the printed backup path.

### 3.1 Private repository and the host deploy key

The repository can be private. The server does not need a GitHub password; give it a **read-only deploy key** for V4:

```bash
sudo -u aasb mkdir -p /home/aasb/.ssh
sudo -u aasb chmod 700 /home/aasb/.ssh
sudo -u aasb ssh-keygen -t ed25519 -N '' \
  -C 'aasb@aasbtech-final v4 deploy' \
  -f /home/aasb/.ssh/id_ed25519_v4
sudo cat /home/aasb/.ssh/id_ed25519_v4.pub
```

Add that public key in GitHub: repository -> Settings -> Deploy keys -> Add deploy key, with **read-only** access. Then
configure the `aasb` SSH client and switch the remote from HTTPS to SSH:

```bash
sudo -u aasb tee /home/aasb/.ssh/config >/dev/null <<'EOF'
Host github.com
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_ed25519_v4
  IdentitiesOnly yes
EOF
sudo -u aasb chmod 600 /home/aasb/.ssh/config

sudo -u aasb ssh -o StrictHostKeyChecking=accept-new -T git@github.com || true
sudo -u aasb git -C /var/www/aasbtech-app-v1 remote set-url origin git@github.com:Paandian/aasbtech-app-v1.git
sudo -u aasb git -C /var/www/aasbtech-app-v1 fetch --prune origin
```

The first `ssh -T` should say the key authenticated but GitHub does not provide shell access. Only after that test passes,
set the GitHub repository back to **private**. Do not toggle it public for future pulls.

The laptop still downloads CI artifacts with its own authenticated `gh` session. The server only needs the deploy key
for `git fetch`/`git checkout`.

### 3.2 Releases are not automatic

There is currently **no auto-deploy workflow**. CI only verifies and uploads the `build` artifact. A push does not
change `v4.aasbtech.com`; the server does not poll GitHub.

For the next V4 code fix:

```bash
# laptop
git add ... && git commit -m "..." && git push origin main
# wait for the CI run for that commit to be green
gh run download <run-id> -n build -D build-artifact
scp -r build-artifact paandian@152.42.220.232:/tmp/aasb-build

# host, as paandian
sudo chown -R aasb:aasb /tmp/aasb-build
cd /var/www/aasbtech-app-v1
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && ARTIFACT_DIR=/tmp/aasb-build REF=<same-commit> bash scripts/deploy/release.sh'
```

Do **not** only run `git pull`: the running processes use the built `dist` files. `release.sh` performs the tested sequence:
fetch/checkout `REF`, install, back up `dist`, overlay the CI artifact, run `pnpm db:deploy` / `db:seed` / `db:check`,
reload PM2 and wait for `/readyz`. `db:seed` is idempotent; never use `db:migrate` or `db:reset` on this host.

If the environment file changed, reload with `--update-env` or restart through the script. V3 is unaffected.

An automatic deploy job can be added later with a protected workflow, SSH deploy key and manual approval; it is deliberately
not enabled during UAT.

## 4. Rollback

- **Bad build, good schema:** copy the three `dist` folders back from the backup the script printed, then
  `pm2 startOrReload deploy/ecosystem.config.cjs`. Or re-run the script with the previous artifact and commit.
- **Bad migration:** migrations are forward-only. Restore the database dump taken before the release (section 6), then
  deploy the previous build. Never edit an applied migration.

## 5. Email

Staging and production set `MAIL_TRANSPORT=smtp`; the development `log` transport is not acceptable there because it
writes reset links (and therefore tokens) to the API log. The API refuses to boot in production with
`MAIL_TRANSPORT=log`.

- Use the provider's SMTP host, port 587 with STARTTLS (`SMTP_SECURE=false`) or 465 with implicit TLS
  (`SMTP_SECURE=true`).
- Add SPF and DKIM records at the domain; without them, reset mail lands in spam.
- UAT must send to a test inbox only, using SMTP with a redirect/allowlist. `MAIL_TRANSPORT=log` is not an option when
  `NODE_ENV=production`, because the API refuses to boot with it. The switch design is in `docs/migration-plan.md`.
- Verify: request a password reset from `/forgot`, then queue a notification and watch the worker log and the
  `notification`/`job_run` rows. A failed send retries with exponential backoff and ends `FAILED`.

## 6. Backups

Nightly, keep 14 days, and copy off the host:

```bash
mysqldump --single-transaction --routines --triggers \
  -u aasb_app -p'<password>' v4 \
  | gzip > /var/backups/aasb/db-$(date -u +%Y%m%d).sql.gz
```

A restore is `gunzip -c <file> | mysql -u aasb_app -p v4`. Test a restore on a scratch database before it is needed. The
document volume is 149 GB and stays in place; its manifest and backup policy are in `docs/migration-plan.md`.

## 7. Security checklist

- MySQL listens on `127.0.0.1` only; the app user has rights on one schema.
- `.env` is mode 600, owned by `aasb`, never in git.
- `ufw` allows only 22/80/443; `sudo ufw enable`.
- TLS from certbot; renewals are handled by the certbot timer. Enable HSTS only after the domain is final.
- `NODE_ENV=production` so the refresh cookie is `Secure`.
- No `SEED_ADMIN_*` values left in `.env`.
- Rotate `JWT_SECRET` only with a planned sign-out of every session. Rotating `APP_ENCRYPTION_KEY` requires re-sealing
  `mfa_secret_enc` (and later `nric_enc`) first.

## 8. Troubleshooting

| Symptom                                                           | Check                                                                                                                                                                        |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 502 from Nginx                                                    | `pm2 status`; `pm2 logs aasb-api --lines 100`; `curl -v http://127.0.0.1:8080/readyz`                                                                                        |
| `readyz` says database not ok                                     | MySQL service, `DATABASE_URL`, `pnpm db:check`                                                                                                                               |
| API up, `/readyz` 503, log says `RSA public key is not available` | MySQL 8 `caching_sha2_password` cold auth after a restart; the pool must set `allowPublicKeyRetrieval: true` (`apps/api/src/db/connection.ts`), then rebuild/restart the API |
| Sign-in returns 500                                               | API log; `JWT_SECRET`/`APP_ENCRYPTION_KEY` present and valid                                                                                                                 |
| Reset mail never arrives                                          | `MAIL_TRANSPORT`, SMTP credentials, provider logs; API log for `password reset mail failed`                                                                                  |
| Notifications stuck                                               | `notification.status`, `attempts`, `last_error`; `job_run`; worker log                                                                                                       |
| Worker crashed mid-batch                                          | restart the worker; boot requeues `SENDING` rows                                                                                                                             |
| Login works, reload logs out                                      | refresh cookie `Secure` over http, or `APP_WEB_URL`/domain mismatch                                                                                                          |
| Nginx 404 on a client route                                       | `try_files $uri /index.html` missing                                                                                                                                         |

Logs: `pm2 logs aasb-api`, `pm2 logs aasb-worker`, `/var/log/nginx/error.log`, `journalctl -u mysql`.

## 9. CI artifact contract

`.github/workflows/ci.yml` uploads:

```text
apps/api/dist
apps/web/dist
packages/contracts/dist
```

If the deploy layout changes, update both the workflow and `scripts/deploy/release.sh` (`DIRS`).
