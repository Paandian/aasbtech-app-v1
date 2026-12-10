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

**Why this exists:** your laptop is logged into GitHub, but the server is a different machine. When `release.sh` runs
on the server it executes `git fetch` as the `aasb` service user. If the repository is private, that user needs its own
credential. A **read-only deploy key** gives the server permission to read this one repository; it cannot push or access
your other repositories.

- Repository **public**: the fetch works without a key, but you must keep it public permanently or add the key later.
- Repository **private**: add the key once; you no longer need to toggle the repository public for releases.
- Do not copy your personal SSH key or GitHub password to the server.

Generate the key as `aasb`:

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

The release script runs as `aasb` and writes its `dist` backup under `/var/backups/aasb`. That directory must be
writable by `aasb`; otherwise the release stops at `mkdir ... Permission denied`:

```bash
sudo install -d -m 750 -o aasb -g aasb /var/backups/aasb
sudo chown -R aasb:aasb /var/backups/aasb
sudo -u aasb touch /var/backups/aasb/.write-test && sudo -u aasb rm /var/backups/aasb/.write-test
```

The release script backs up the `dist` folders, but it does **not** replace a database backup. Before a schema-changing
release:

```bash
set -o pipefail
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="/var/backups/aasb/$STAMP"
sudo install -d -m 700 -o root -g root "$BACKUP"

# Use the app user and TCP. Without -h, MySQL sees 'localhost' and the user is
# defined as 'aasb_app'@'127.0.0.1'.
V4_DB_PASS="$(sudo -u aasb cat /home/aasb/.v4_db_pass)"
mysqldump --protocol=TCP -h 127.0.0.1 -u aasb_app -p"$V4_DB_PASS" \
  --no-tablespaces --single-transaction --triggers v4 \
  | gzip \
  | sudo tee "$BACKUP/v4.sql.gz" >/dev/null

sudo chmod 600 "$BACKUP/v4.sql.gz"

# Verify the dump ends correctly.
sudo test -s "$BACKUP/v4.sql.gz" && echo "backup exists"
sudo gunzip -c "$BACKUP/v4.sql.gz" | tail -2
```

The last line must show `-- Dump completed`. The backup directory is `700` and the file `600`; the file contains PII.
The `aasb_app` user has rights only on `v4`, never on the V3 `aasbtech` schema.

Also confirm the document volume/overlay is healthy:

```bash
findmnt /srv/aasb-uat-docs/merged
```

Do not release on a failed or unverified backup.

## 4. Download the tested artifact

`<run-id>` is a placeholder; never type the angle brackets. In a browser it is the number at the end of the Actions
run URL (`.../actions/runs/48510837597`). In a terminal it is the `ID` column:

```bash
gh run list --branch main --limit 10
gh run view <run-id> --json headSha,status,conclusion
```

The current example is run **48510837597**, commit **e76fdf3**. Use the run whose `headSha` matches the commit you are
releasing.

On the host, remove the previous staging directory first. It is owned by `aasb`, so `paandian` cannot overwrite it:

```bash
sudo rm -rf /tmp/aasb-build
```

On the laptop, use a fresh download directory. **`gh` belongs on the laptop, not the production host.** Production only
receives the extracted artifact with `scp`; it does not need GitHub CLI.

```powershell
Remove-Item -Recurse -Force build-artifact -ErrorAction SilentlyContinue
gh run download 48510837597 -n build -D build-artifact
scp -r build-artifact paandian@152.42.220.232:/tmp/aasb-build
```

If the laptop does not have `gh`, open the CI run in GitHub → **Artifacts** → download `build`, extract it, and `scp`
the resulting `apps`/`packages` tree.

`scp` copies the source directory **inside** the target if the target already exists. Removing `/tmp/aasb-build` first
ensures the artifact lands as `/tmp/aasb-build/apps/...`, not `/tmp/aasb-build/build-artifact/apps/...`.

On the host:

```bash
sudo chown -R aasb:aasb /tmp/aasb-build
ls -ld /tmp/aasb-build/apps/api/dist \
      /tmp/aasb-build/apps/web/dist \
      /tmp/aasb-build/packages/contracts/dist
```

## 5. Run the release

The `REF` must be the **same commit** as the artifact. For the current example:

```bash
cd /var/www/aasbtech-app-v1
sudo -u aasb -H bash -lc \
  'source ~/.nvm/nvm.sh && cd /var/www/aasbtech-app-v1 && ARTIFACT_DIR=/tmp/aasb-build REF=e76fdf3 bash scripts/deploy/release.sh'
```

For a future release, replace `e76fdf3` with that release's commit. Do not type `<same-commit>`; it is a placeholder,
not a command. The `cd` inside the `sudo` shell matters because `sudo -u aasb` otherwise starts in `/home/aasb`.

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
