# 03 - Production fresh deployment

Use this when building a **new V4 host** or installing V4 beside the live V3 app. It does not touch the `aasbtech`
schema, the V3 Nginx site or the V3 PM2 process.

For the current UAT host's exact copy-paste sequence and live log, use [`docs/uat-deployment.md`](../uat-deployment.md).
This page is the production-shaped procedure; the UAT appendix records the specific host history.

## 1. Pre-flight

Confirm:

- DNS points the V4 hostname at the server.
- Ports 22/80/443 are open.
- MySQL 8 is installed and healthy.
- There is enough disk for the app, a database dump and the document strategy.
- V3 is healthy before you start:

```bash
pm2 ls
curl -fsSI https://aasbtech.com/ | head -n 1
sudo nginx -t
```

Record the V3 PM2 process, user and Nginx file. Never edit `/etc/nginx/sites-available/aasbtech`.

## 2. Host packages

```bash
sudo apt update
sudo apt install -y nginx mysql-server git curl certbot unzip acl
```

Install Node 22 through nvm for the `aasb` service user; do **not** install a new system Node over V3's runtime:

```bash
sudo adduser --system --group --home /home/aasb --shell /bin/bash aasb
sudo -u aasb -H bash -c \
  'curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash'
sudo -u aasb -H bash -c \
  'export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm install 22.23.4; nvm alias default 22.23.4; node -v'
sudo -u aasb -H bash -c \
  'export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; corepack enable; corepack prepare pnpm@12.23.0 --activate; pnpm -v'
```

The system `/usr/bin/node` may be v18. Every V4 command must use `source ~/.nvm/nvm.sh`; verify `which node` shows
`/home/aasb/.nvm/versions/node/v22.23.4/bin/node`.

## 3. V4 directory and code

```bash
sudo mkdir -p /var/www/aasbtech-app-v1 /var/backups/aasb
sudo chown -R aasb:aasb /var/www/aasbtech-app-v1 /var/backups/aasb

sudo -u aasb git clone git@github.com:Paandian/aasbtech-app-v1.git /var/www/aasbtech-app-v1
cd /var/www/aasbtech-app-v1
sudo -u aasb git checkout --force <green-commit>
```

If the repository is private, add the host's read-only deploy key first; see
[04 - Production release update](04-prod-release-update.md) §2.

## 4. MySQL

Create the schema and a dedicated user; never use root from the app:

```sql
CREATE DATABASE v4 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'aasb_app'@'127.0.0.1' IDENTIFIED BY '<long-random-password>';
GRANT ALL PRIVILEGES ON v4.* TO 'aasb_app'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Restore the signed-off V4 dump into `v4` if this is a UAT/production copy. Do not dump the V3 `aasbtech` schema into
`v4`; the schemas differ. A fresh empty V4 database is also valid for a new installation, but it will not contain
casefiles or claims.

## 5. Documents

Choose one:

- **New V4 host, no V3 docs:** create `/var/www/aasb-uat-docs` (or the production equivalent), copy/restore the V4
  document set, and make it owned by `aasb`.
- **Same host as V3:** use an overlay so V4 reads the V3 volume but writes only its own upper layer. The exact UAT
  overlay commands are in [`docs/uat-deployment.md`](../uat-deployment.md) §6.

Never point `DOCS_ROOT` at the live V3 document volume as a writable root.

## 6. `.env`

```bash
sudo -u aasb cp deploy/staging.env.example .env
sudo -u aasb chmod 600 .env
sudo -u aasb nano .env
```

Required values:

```dotenv
NODE_ENV=production
PORT=8080
API_HOST=127.0.0.1
DATABASE_URL="mysql://aasb_app:<password>@127.0.0.1:3306/v4"
APP_WEB_URL=https://<v4-host>
JWT_SECRET=<openssl rand -base64 48>
APP_ENCRYPTION_KEY=<openssl rand -base64 32>
MAIL_TRANSPORT=smtp
SMTP_HOST=<provider or local Mailpit>
SMTP_PORT=587
SMTP_SECURE=false
SMTP_FROM="AASB <no-reply@example.test>"
DOCS_ROOT=/path/to/v4-documents
DOCS_ACCEL_PREFIX=/internal-docs
MERIMEN_ENABLED=false
MERIMEN_SOURCE=local
MERIMEN_LOCAL_ROOT=/var/www/application/csv_inbound_v4
```

`NODE_ENV=production` rejects `MAIL_TRANSPORT=log`. Use a test sink/redirect for UAT; real SMTP only after cutover
approval. Keep Merimen disabled until the shadow/SFTP test is approved.

## 7. Install, migrate and seed

```bash
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm install --frozen-lockfile --prod=false'
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm db:generate'
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm db:deploy'
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm db:seed'
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && pnpm db:check'
```

Expected seed: **41 permissions / 181 role_permissions**. `db:check` must print `parity check passed`.

If the database is empty, create the first admin with `SEED_ADMIN_*` once, rerun `pnpm db:seed`, then remove those
lines. Never leave a seed password in `.env`.

## 8. Nginx and TLS

Add a **new** site; do not edit `aasbtech`:

```bash
sudo mkdir -p /var/www/letsencrypt/.well-known/acme-challenge
sudo chown -R www-data:www-data /var/www/letsencrypt
```

Create a temporary HTTP vhost for `<v4-host>` that serves the ACME challenge, reload Nginx, then:

```bash
sudo certbot certonly --webroot -w /var/www/letsencrypt -d <v4-host>
```

Copy `deploy/nginx/aasb-staging.conf` to `/etc/nginx/sites-available/aasb-v4`, replace the domain and document alias,
then enable and reload:

```bash
sudo sed -i 's/staging\.example\.com/<v4-host>/g' /etc/nginx/sites-available/aasb-v4
sudo sed -i 's#alias /mnt/volume_sgp1_01/aasb/docs/#alias /path/to/v4-documents/#' /etc/nginx/sites-available/aasb-v4
sudo ln -sfn /etc/nginx/sites-available/aasb-v4 /etc/nginx/sites-enabled/aasb-v4
sudo nginx -t && sudo systemctl reload nginx
```

The V4 site proxies `/api`, `/healthz` and `/readyz` to `127.0.0.1:8080`, serves the SPA from `apps/web/dist`, and
aliases `/internal-docs/` to the V4 document root. Never stop Nginx for the certificate.

## 9. Start V4 and register reboot

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 start deploy/ecosystem.config.cjs'
sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && pm2 save'
```

Install the known-good `pm2-aasb` unit with the `aasb` nvm PM2 path and `PM2_HOME=/home/aasb/.pm2`; the exact unit is in
[`docs/uat-deployment.md`](../uat-deployment.md) §9.1. Then:

```bash
systemctl is-enabled pm2-aasb
systemctl status pm2-aasb --no-pager
curl -fsS https://<v4-host>/healthz
curl -fsS https://<v4-host>/readyz
curl -fsSI https://aasbtech.com/ | head -n 1
```

V3 must remain HTTP 200. A reboot test needs a maintenance window because it interrupts V3.

## 10. UAT/production settings

Set these before testing:

| Setting                   | UAT   | Production after cutover       |
| ------------------------- | ----- | ------------------------------ |
| `jobs.claims.enabled`     | false | on when the business is ready  |
| `jobs.tat_alerts.enabled` | false | on after V3 TAT is stopped     |
| `jobs.merimen.enabled`    | false | on after V3 Merimen is stopped |

Never enable V4 Merimen against the live V3 folder until the owner confirms the cutover window.
