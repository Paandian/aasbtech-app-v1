# 01 - Development fresh deployment

Use this on a **new Windows development machine** with no local checkout. It creates a local API, web client and MySQL
database. It does not touch the UAT or production host.

For an existing machine that only needs new code, use [02 - Development release update](02-dev-release-update.md).
For machine-specific Docker/portable MySQL details, see [`docs/dev-environment.md`](../dev-environment.md).

## 1. Prerequisites

| Tool            | Required                                                      |
| --------------- | ------------------------------------------------------------- |
| Git for Windows | current                                                       |
| Node.js         | 22.x (`node -v`; the repo requires `>=22.11 <23`)             |
| pnpm            | 12.23.0 via corepack                                          |
| MySQL 8         | Docker `aasb-mysql8` on `127.0.0.1:3307`, or portable MySQL 8 |
| PowerShell      | Windows PowerShell 5.1 or PowerShell 7                        |

```powershell
node --version
corepack enable
corepack prepare pnpm@12.23.0 --activate
pnpm --version
git --version
```

PowerShell 5.1 does **not** support `&&`; run commands on separate lines.

## 2. Clone and install

```powershell
cd D:\GitHub
git clone https://github.com/Paandian/aasbtech-app-v1.git
cd aasbtech-app-v1
pnpm install --frozen-lockfile
```

## 3. Create the local `.env`

```powershell
Copy-Item .env.example .env
notepad .env
```

For Docker MySQL on port 3307:

```dotenv
NODE_ENV=development
PORT=8080
API_HOST=0.0.0.0
DATABASE_URL="mysql://root:aasb_dev@127.0.0.1:3307/aasbtech_app_v1"
APP_WEB_URL=http://localhost:5173
MAIL_TRANSPORT=log
DOCS_ROOT=data/docs
MERIMEN_ENABLED=false
MERIMEN_SOURCE=local
MERIMEN_LOCAL_ROOT=data/integration
```

For a portable MySQL with an empty root password, change the URL to
`mysql://root@127.0.0.1:3306/aasbtech_app_v1`. Never commit `.env`.

## 4. Create/update the local database

```powershell
pnpm db:generate
pnpm db:deploy
pnpm db:seed
pnpm db:check
```

- `db:deploy` applies committed Prisma migrations; it is safe to rerun.
- `db:seed` loads roles, permissions, workflow phases, document types and settings. It is idempotent.
- `db:check` must print `parity check passed` (Windows may warn about `lower_case_table_names=1`; that is expected).

Do **not** run `db:reset`, `db:migration` or `migrate-v3*` on an existing database. For a completely empty local
database, `db:deploy` plus `db:seed` is enough.

## 5. Create a local sign-in

Set these once in `.env`, run `pnpm db:seed`, then remove them:

```dotenv
SEED_ADMIN_EMAIL=you@example.test
SEED_ADMIN_USERNAME=localadmin
SEED_ADMIN_PASSWORD=choose-a-long-password
```

The seed skips the account if the email or username already exists.

## 6. Start the app

Open two terminals:

```powershell
# terminal 1
pnpm --filter @aasb/api dev
```

```powershell
# terminal 2
pnpm --filter @aasb/web dev
```

Open `http://localhost:5173`. The API listens on `http://127.0.0.1:8080`; Vite proxies `/api`.

## 7. Verify

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Run these on separate lines. A successful fresh setup has:

- `/welcome` after sign-in;
- a non-empty `/casefiles` queue (migrated local data, if present);
- `pnpm db:check` passing.

If the queue or reference pickers are empty, the local database has no migrated V3 data. That is expected on a truly
fresh machine; use the UAT dump or the ETL when the task needs real data.

## Common problems

| Symptom                       | Check                                                                |
| ----------------------------- | -------------------------------------------------------------------- |
| `ECONNREFUSED 127.0.0.1:3307` | Start the Docker `aasb-mysql8` container                             |
| MySQL auth error              | Docker uses `root:aasb_dev`; portable may use an empty root password |
| `DATABASE_URL is not set`     | Run commands from the repository root with `.env` present            |
| `pnpm` not found              | `corepack enable` and activate pnpm 12.23.0                          |
| PowerShell `&&` error         | Run commands separately or use `pwsh`                                |
| Empty reference data          | Run `pnpm db:seed`; real V3 data needs the ETL/dump                  |
