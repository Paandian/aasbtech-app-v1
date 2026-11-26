# AASB Online Reporting System — V4

[![CI](https://github.com/Paandian/aasbtech-app-v1/actions/workflows/ci.yml/badge.svg)](https://github.com/Paandian/aasbtech-app-v1/actions/workflows/ci.yml)

Loss-adjusting case management for the Malaysian general-insurance market. This repository is the V4 rebuild of the
production V3 system (Vue 2 + Express + MySQL), specified in the `srs` repository.

**Status: Phase 4 stage 1 complete locally; Phase 5 in progress; admin ADM-0 through ADM-8 complete** — Phase 3 is complete as
scripts (P3-01 … P3-15; first staging run pending a host). The V3→V4 ETL loads every V3 slice from `v3_raw`: reference
data, 191 users, 45,626 casefiles with holders and timeline, 193,618 document rows reconciled against the 194,638-file
volume (193,569 size+SHA-256 verified), 43,013 archived claims, 2,307 monthly groups, settings and 171 pending Merimen
rows. Phase 5 already has casefile list/detail/edit, document download/upload/delete, the 20 workflow actions, claim
capture at complete investigation, comments and the per-file audit feed. The final UI direction is the ADJors corporate
shell (Design-05: Design-03 hero + Design-02 body), now ported into Vue with the shared header/footer, sortable queue,
collapsible casefile cards and unified dialogs. **`design.md` is the canonical design system.**

The admin dashboard is complete: **ADM-0 through ADM-8** — a permission-filtered admin area, a real-count overview,
user management with invitations, deactivation and super-admin guards, role bundles, master data, global audit,
system operations, integrations, tenant branding and bulletins. A committed Playwright flow covers the admin write path,
the notice board, audit records and the super-only boundary. The remaining product work is detail-search/export, queue
stats/TAT, monthly claims and reports, P5-02 NRIC visibility, staging/UAT, feature parity and owner review of 2,015
orphan files; the 45 missing files are accepted broken links. Deployment and cutover are documented in
`docs/deployment.md` and **`docs/migration-plan.md`**; implementation state and known gaps: **`docs/progress.md`**.

|                         |                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Spec (external, pinned) | `docs/README.md` → `Paandian/srs` @ `ae59511`                                                                                         |
| V3 backend              | `D:\GitHub\aasbtech-v3\do-backend-v3` — read-only evidence, never modified from here                                                  |
| V3 client               | `D:\GitHub\aasbtech-v3\do-client-v3` — read-only evidence                                                                             |
| Next task               | Admin ADM-2 — organisation and insurance master data (first admin slice with a migration: `state.is_active`); then ADM-3 global audit |
| Local environment       | `docs/dev-environment.md` — Docker MySQL 8, or portable MySQL 8 without Docker                                                        |

## Stack

Fixed by `srs/progress.md` §5. Do not change without owner approval.

| Layer    | Choice                                                                           |
| -------- | -------------------------------------------------------------------------------- |
| Language | TypeScript, `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` |
| Runtime  | Node 22 LTS (production runs 22.23.4)                                            |
| API      | Express 5, Zod validation, Prisma, MySQL 8                                       |
| Reports  | Hand-written SQL in `reports/`                                                   |
| Web      | Vue 3, Vite, Pinia, TanStack Query, custom CSS (no UI framework)                 |
| Jobs     | MySQL outbox + separate worker process (`SKIP LOCKED`)                           |
| Tests    | Vitest, Supertest, Playwright                                                    |

## Layout

```text
apps/api/              Express 5 API + worker entrypoint; generated Prisma client (P3-09, P3-12)
apps/web/              Vue 3 client (P3-13)
packages/contracts/    Zod schemas, DTO types, permission constants — one definition for both sides (P3-08)
prisma/                schema.prisma + migrations (P3-05, P3-06)
prisma.config.ts       Prisma 7 CLI config (schema path, migrations path, DATABASE_URL)
scripts/db/            migration helpers (collation normaliser)
scripts/migrate-v3/    ETL, manifest reconciliation, gates G1–G13 (Phase 4)
docs/                  spec pointer, baseline pin, decisions, local environment notes, guidance cards, deployment runbook, migration plan
deploy/                PM2 ecosystem, Nginx site, staging env template
scripts/deploy/        release script: CI artifact overlay, migrations, PM2 reload, health check
docker-compose.dev.yml local MySQL 8 with production settings
.github/workflows/     CI: MySQL 8, migrations, checks, both test suites, browser E2E, build artifact
```

`aasbtech-v3/` may exist in the working directory as an untracked copy of the V3 trees. It is gitignored and is never
part of this repository.

## Prerequisites

- Node `>=22.11 <23` (`.nvmrc`)
- pnpm via corepack: `corepack enable pnpm`
- **MySQL 8** for local development. Use `docker compose -f docker-compose.dev.yml up -d` (port 3307) so the server
  matches production: 8.0.46, `utf8mb4_0900_ai_ci`, `+00:00`, `lower_case_table_names=0`, strict mode.
  XAMPP's MariaDB 10.4 stays on 3306 and is used only for the V3 `auth_crud` snapshot — it cannot reproduce the V4
  server shape (see `docs/decisions.md` #7).

```bash
cp .env.example .env          # DATABASE_URL points at 127.0.0.1:3307
docker compose -f docker-compose.dev.yml up -d
```

Then set `JWT_SECRET` and `APP_ENCRYPTION_KEY` in `.env` (generation commands are in `.env.example`). The optional
`SEED_ADMIN_EMAIL` / `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` keys make `pnpm db:seed` create a development
sign-in account once; leave them unset on shared machines.

**Working on a machine without Docker?** XAMPP's MariaDB is supported for day-to-day work, with three rules that keep
the schema honest — see `docs/dev-environment.md`. The short version: apply committed migrations (`pnpm db:deploy`) on
either server, but author them only on MySQL 8 (`pnpm db:migration` refuses on MariaDB).

## Commands

```bash
pnpm install
pnpm build          # pnpm -r build, topological
pnpm typecheck      # pnpm -r typecheck
pnpm test           # Vitest + Supertest
pnpm test:e2e       # Playwright against the local API, web and database

pnpm db:validate    # prisma validate
pnpm db:generate    # generate the client into apps/api/src/generated/prisma
pnpm db:migration   # create-only → normalise collation → apply  (use this for new migrations)
pnpm db:deploy      # apply committed migrations (CI/CD, staging, production)
pnpm db:seed        # tenant, 12 roles, 37 permissions, role bundles, BI workflow, document types, optional admin user
pnpm db:check       # server version, collation, sql_mode, time zone — proves this machine matches production
pnpm db:studio

# V3 → V4 ETL (local; the reset is destructive on the target schema only)
pnpm migrate-v3:reset -- --yes
pnpm migrate-v3
```

The API, the worker and the web client are separate processes: `pnpm --filter @aasb/api dev`,
`pnpm --filter @aasb/api worker`, and `pnpm --filter @aasb/web dev`. The Vite server proxies `/api`, `/healthz` and
`/readyz` to 8080. `worker:once` processes one outbox batch and exits — useful for a manual check. In production PM2
runs the API and worker (P3-15) and Nginx serves the built SPA.

`apps/web` builds with `vue-tsc --noEmit` and then Vite. The final design system is **`design.md`**; the original design
reference is `Resources/interfere-design-md-full.md`. The app uses custom CSS tokens, no UI framework.

CI (`.github/workflows/ci.yml`) runs on pushes to `main` and on pull requests: Node 22 via `.nvmrc`, pnpm via corepack,
a `mysql:8.0` service, then migrations, seed, `db:check`, typecheck, lint, format, both test suites, the Playwright
browser flow, build, and `apps/api/dist`, `apps/web/dist` plus `packages/contracts/dist` as a seven-day artifact. It sets
the MySQL session time zone explicitly because GitHub service containers cannot take extra `mysqld` flags.

Deployment is a separate runbook: **`docs/deployment.md`**. In short, a release overlays the CI artifact on the git
checkout at `/var/www/aasbtech-app-v1`, applies migrations, reloads PM2 (one API, one worker) and checks `/readyz`;
Nginx serves the SPA and proxies the API. Email is SMTP through nodemailer when `MAIL_TRANSPORT=smtp`; `log` is
development-only.

The V3 → V4 pathway — local ETL development, a production-dump rehearsal, UAT on `v4.aasbtech.com`, the cutover window
and rollback — is **`docs/migration-plan.md`**. It also defines the UAT safety switches (email, Merimen, claims, TAT).

## Conventions

These come from `srs/to-be/01` and `srs/to-be/02`; they are not style preferences.

1. **Scope comes from the token.** A request never supplies its own roles, branches or user id.
2. **One write path per concept.** A casefile's workflow position changes only through `POST /casefiles/:id/transitions`.
3. **Transitions, events and assignments commit in one transaction.** Every casefile write also writes a
   `casefile_event`.
4. **JSON is `snake_case`** and matches the database column names; there is no transformation layer to drift.
5. **UTC storage.** `DATETIME(3)` is UTC; business dates are `DATE`; Kuala Lumpur rendering happens in the client.
6. **Table and column names are lower-case `snake_case`.** Production MySQL runs `lower_case_table_names = 0`.
7. **Ids are preserved verbatim** from V3. Never renumber.

## Schema decisions — read `docs/decisions.md` before changing the model

The SRS target model asks for two things Prisma cannot describe: MySQL `CHECK` constraints and a generated
`active_key` column. **Both are deliberately not used.** Rules live in Zod and the service layer; the one-active-holder
rule is still enforced by the database via `UNIQUE (active_key)`, maintained by the assignment service. The result is a
schema that fully describes the database, with no hand-written DDL in migrations.

Other standing decisions: `snake_case` field names (so Prisma output _is_ the API JSON), no FK on actor columns, and
`casefile_claim.total` computed rather than stored. Rationale and reversal cost for each: `docs/decisions.md`.

## Licence

Internal, proprietary, all rights reserved. See `LICENSE-NOTE.md`.
