# 02 - Development release update

Use this on an existing development machine when the repository is already cloned and the local database has data you
want to keep. It does not touch UAT or production.

## 1. Pre-flight

```powershell
cd D:\GitHub\aasbtech-app-v1
git status
git branch --show-current
```

Do not pull over uncommitted work. Stash or commit it first.

## 2. Pull and install

```powershell
git pull --ff-only origin main
pnpm install --frozen-lockfile
```

If the lockfile changed, `--frozen-lockfile` is still the correct choice for a normal release. If it fails, the branch
and lockfile are out of sync; stop and fix that rather than deleting the lockfile.

## 3. Apply database changes

```powershell
pnpm db:generate
pnpm db:deploy
pnpm db:seed
pnpm db:check
```

- `db:deploy` applies any new committed migrations.
- `db:seed` is idempotent reference/permission data. It does not replace casefiles or claims.
- `db:check` must pass.
- Never run `db:reset` or `db:migration` on a database with data.

If no migration or seed changed, the commands still complete without changing data. That is fine.

## 4. Run the gates

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

PowerShell 5.1 does not support `&&`; use separate lines or `pwsh`.

## 5. Restart the local dev servers

Stop the old `pnpm --filter @aasb/api dev` and `pnpm --filter @aasb/web dev` terminals with `Ctrl+C`, then start them
again:

```powershell
pnpm --filter @aasb/api dev
pnpm --filter @aasb/web dev
```

A reload is required after dependency, Prisma client or environment changes.

## 6. Verify

- Sign in at `http://localhost:5173`.
- Open `/casefiles`, `/my-tasks`, `/listing`, `/integrations` and `/profile`.
- Confirm the database still contains the data you expect.
- Check the API terminal for migration or Prisma errors.

## What not to do

- Do not run `db:reset` or `migrate-v3*`.
- Do not run the UAT/production `release.sh`.
- Do not point the local `.env` at the `v4` host database.
- Do not run `db:seed` with `SEED_ADMIN_*` left in `.env` after the first use.
- Do not use the production document volume as `DOCS_ROOT`.
