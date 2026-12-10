# 04 - Production release update

Use this when `https://v4.aasbtech.com` (or the final V4 host) is already live and you need new code **without losing
data**. The database and document volume are the important parts; code can be rebuilt from git.

There is **no auto-deploy**. A push runs CI and uploads an artifact; it does not update the server. The owner or an
operator explicitly runs the release.

## 1. Pre-flight

```bash
# on the laptop
git status
git log --oneline -1
gh run list --limit 3

# on the host as paandian
df -h / /var/www /var/backups
pm2 ls
v4pm2 ls
curl -fsS https://v4.aasbtech.com/readyz
curl -fsSI https://aasbtech.com/ | head -n 1
```

Requirements:

- The commit is pushed and its CI run is **green**.
- The artifact was built from that exact commit.
- There is enough disk for a backup and the new build.
- V3 and V4 are healthy before you begin.
- You have a release window if the change includes a migration.

Do not deploy a commit whose CI is red. Do not deploy an artifact from a different `REF`.

## 2. Private repository deploy key

The server can fetch a private repository with a read-only deploy key:

```bash
sudo -u aasb mkdir -p /home/aasb/.ssh
sudo -u aasb chmod 700 /home/aasb/.ssh
sudo -u aasb ssh-keygen -t ed25519 -N '' \
  -C 'aasb@aasbtech-final v4 deploy' \
  -f /home/aasb/.ssh/id_ed25519_v4
sudo cat /home/aasb/.ssh/id_ed25519_v4.pub
```

Add the public key in GitHub: repository → Settings → Deploy keys → Add deploy key, **read-only**. Configure:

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
```

The SSH test should authenticate but not provide a shell. Only then keep the GitHub repository private.

## 3. Back up first

The release script backs up the `dist` folders, but it does **not** replace a database backup. Before a schema-changing
release:

```bash
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
sudo mkdir -p "/var/backups/aasb/$STAMP"

# Database: use the v4 app user or a privileged account, never the V3 schema.
mysqldump --no-tablespaces --single-transaction --routines --triggers \
  -u aasb_app -p v4 | gzip > "/var/backups/aasb/$STAMP/v4.sql.gz"

# Verify the dump ends correctly.
gunzip -c "/var/backups/aasb/$STAMP/v4.sql.gz" | tail -2
```

Also confirm the document volume/overlay is healthy:

```bash
findmnt /srv/aasb-uat-docs/merged
```

Do not release on a failed or unverified backup.

## 4. Download the tested artifact

On the laptop:

```bash
gh run download <run-id> -n build -D build-artifact
scp -r build-artifact paandian@152.42.220.232:/tmp/aasb-build
```

On the host:

```bash
sudo chown -R aasb:aasb /tmp/aasb-build
ls -ld /tmp/aasb-build/apps/api/dist \
      /tmp/aasb-build/apps/web/dist \
      /tmp/aasb-build/packages/contracts/dist
```

## 5. Run the release

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && ARTIFACT_DIR=/tmp/aasb-build REF=<same-commit> bash scripts/deploy/release.sh'
```

`release.sh`:

1. fetches/checks out `REF`;
2. installs dependencies and generates the Prisma client;
3. backs up the current `dist` folders to `/var/backups/aasb/<timestamp>`;
4. overlays the artifact;
5. runs `pnpm db:deploy`, `pnpm db:seed` and `pnpm db:check`;
6. reloads PM2 and polls `/readyz`;
7. restores the previous `dist` and reloads if the health check fails.

`db:seed` is idempotent. Never replace it with `db:migrate`, `db:reset` or an ETL.

If the environment file changed, verify `--update-env`/the PM2 reload captured it; otherwise the old environment may
remain in the running process.

## 6. Verify

```bash
v4pm2 ls
curl -fsS https://v4.aasbtech.com/healthz
curl -fsS https://v4.aasbtech.com/readyz
curl -fsSI https://aasbtech.com/ | head -n 1
```

Then sign in and check the changed area. Check `v4pm2 logs aasb-api` and `v4pm2 logs aasb-worker` for errors.

Do not use `pm2 restart all` or `pm2 delete all`.

## 7. Rollback

- **Bad build, schema healthy:** restore the three `dist` folders from the backup printed by `release.sh`, then
  `v4pm2 restart aasb-api aasb-worker` (or `pm2 startOrReload deploy/ecosystem.config.cjs` as `aasb`).
- **Bad migration/data:** restore the pre-release `v4` dump and document manifest, then deploy the previous build.
  Migrations are forward-only; never edit an applied migration.
- **Bad Nginx site:** remove `/etc/nginx/sites-enabled/aasb-v4`, `sudo nginx -t && sudo systemctl reload nginx`.
- **V3:** no action. The V3 Nginx file, schema, PM2 process, inbox and document volume are untouched.

## 8. What not to do

- Do not run `git pull` alone; the API/worker use built `dist` files and Nginx serves the built web bundle.
- Do not run `db:reset`, `db:migration`, `migrate-v3*` or a V3 ETL on the shared host.
- Do not point `DOCS_ROOT` at the production document volume as a writable root.
- Do not enable Merimen against the live V3 inbox without the owner's cutover instruction.
- Do not leave the repo public just to pull; use the read-only deploy key.
