# Commands

Everything is run from the repository root unless stated. Node 22 and pnpm (via `corepack enable pnpm`) are required.

## First run on a machine

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d      # or a portable MySQL 8 on 3307
cp .env.example .env                                 # then set the real values
pnpm db:generate
pnpm db:deploy && pnpm db:seed
pnpm db:check
```

`.env` must contain `DATABASE_URL`, `JWT_SECRET` and `APP_ENCRYPTION_KEY`; the API refuses to boot without them. See
`docs/dev-environment.md` for the portable-MySQL variant and the password difference.

## Everyday gates

```bash
pnpm typecheck        # tsc across workspaces + prisma/scripts
pnpm lint
pnpm format:check     # or: pnpm format
pnpm test             # Vitest: API (Supertest) and web
pnpm build            # contracts → api, web
```

All five are what CI runs. Run them before pushing.

## Database

```bash
pnpm db:check         # version, collation, sql_mode, effective UTC offset
pnpm db:studio        # Prisma Studio
pnpm db:deploy        # apply committed migrations (safe on MySQL 8 and MariaDB)
pnpm db:migration     # create a migration — refuses to run against MariaDB
pnpm db:seed          # tenant, roles, permissions, workflow, document types (idempotent)
```

Migrations are authored on MySQL 8 only: Prisma emits `LONGTEXT` for JSON on MariaDB and `JSON` on MySQL 8.

## Dev servers

```bash
pnpm --filter @aasb/api dev       # API on 8080
pnpm --filter @aasb/api worker    # outbox worker, separate process
pnpm --filter @aasb/web dev       # web on 5173, proxies /api to 8080
```

Stop them before a refactor: both `dev` scripts watch files and will restart on every save.

## Phase 4 — migration (local)

```bash
pnpm migrate-v3:reset -- --yes    # drop/recreate the target, seed reference data, no admin
pnpm migrate-v3                   # v3_raw → target, then run the gates
```

Source is `v3_raw` on the same server; the target is whatever `DATABASE_URL` names. The ETL refuses `aasbtech`,
`v3_raw`, `mysql`, `sys`, `information_schema` and `performance_schema` as targets.

Restore the source snapshot once per machine:

```bash
docker exec -i aasb-mysql8 mysql -uroot -paasb_dev < data\v3_raw-20261125.sql
```

Expected after a full run: 191 users, 45,626 casefiles, 125,062 assignments, 558,425 events, 193,618 documents,
43,013 legacy claims, 2,307 monthly groups, 171 Merimen rows, 3,335 migration issues.

## Orphan files

```bash
pnpm report:orphans               # classify + rewrite data/orphan-*.{csv,txt}
pnpm decide:orphans               # dry run: what would be recorded
pnpm decide:orphans -- --yes      # record DUPLICATE_OF_MIGRATED / IGNORED_JUNK / UNATTRIBUTED
```

Build the archive on the droplet, where the document volume lives:

```bash
cd /mnt/volume_sgp1_01/aasb
./zip-orphans.sh orphan-unique-files-20261125.txt orphan-unique-sha256-20261125.txt ~/orphan-archive
```

It hash-verifies every file before adding it, refuses to overwrite, and deletes nothing.

## Visual check

The screens can be screenshotted and measured without a human looking at the browser. Requires the API (8080) and web
(5173) dev servers, and a local account whose credentials you set in the environment.

```powershell
$env:VISUAL_EMAIL='you@local.test'
$env:VISUAL_PASSWORD='...'
$env:VISUAL_BASE='http://localhost:5173'      # omit if Vite got 5173; it picks 5174 when busy

pnpm --filter @aasb/web visual:shot list 1440
pnpm --filter @aasb/web visual:shot detail 1440 /casefiles/236982

# computed layout: element rects, scroll containers, overflow and z-index
node apps/web/visual/diagnose.mjs
```

The script signs in through the real form, waits for the table, writes `visual-<name>.png` (gitignored) and prints any
inner scroll containers plus console errors. `448`-wide viewports are worth running for the mobile collapse.

## Editing data is safe locally

The V4 target (`aasbtech_app_v1`) is a disposable copy. Writes are expected; `v3_raw` is never touched and email is a
log transport unless you set `MAIL_TRANSPORT=smtp`.

```bash
# back to the exact migrated state (about 80 seconds)
pnpm migrate-v3:reset -- --yes
pnpm migrate-v3
```

Two habits keep experiments honest: use a handful of known casefiles rather than whatever is first in the list, and
reset before comparing counts or running a report gate.

## Git and CI

```bash
git status --short
git add -A && git commit -m "..."
git push
gh run list --limit 5
gh run watch
gh run view --log-failed
```

See `guidance/github.md`.

## Secrets that must never enter git

`.env`, `data/` (contains production dumps and personal data), `uploads/`, `docs-files/`. All are in `.gitignore`;
`git status --short` should never list them.
