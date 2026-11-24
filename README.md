# AASB Online Reporting System — V4

Loss-adjusting case management for the Malaysian general-insurance market. This repository is the V4 rebuild of the
production V3 system (Vue 2 + Express + MySQL), specified in the `srs` repository.

**Status: Phase 3 (scaffold).** Workspaces, TypeScript base and repository conventions exist. No feature code yet.

| | |
|---|---|
| Spec (external, pinned) | `docs/README.md` → `Paandian/srs` @ `ae59511` |
| V3 backend | `D:\GitHub\aasbtech-v3\do-backend-v3` — read-only evidence, never modified from here |
| V3 client | `D:\GitHub\aasbtech-v3\do-client-v3` — read-only evidence |
| Next task | `srs/task.md` → P3-03 (TypeScript base), then P3-05 (`prisma/schema.prisma`) |

## Stack

Fixed by `srs/progress.md` §5. Do not change without owner approval.

| Layer | Choice |
|---|---|
| Language | TypeScript, `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` |
| Runtime | Node 22 LTS (production runs 22.23.4) |
| API | Express 5, Zod validation, Prisma, MySQL 8 |
| Reports | Hand-written SQL in `reports/` |
| Web | Vue 3, Vite, Pinia, TanStack Query, custom CSS (no UI framework) |
| Jobs | MySQL outbox + separate worker process (`SKIP LOCKED`) |
| Tests | Vitest, Supertest, Playwright |

## Layout

```text
apps/api/              Express 5 API + worker entrypoint (P3-09, P3-12)
apps/web/              Vue 3 client (P3-13)
packages/contracts/    Zod schemas, DTO types, permission constants — one definition for both sides (P3-08)
prisma/                schema.prisma + migrations (P3-05, P3-06)
scripts/migrate-v3/    ETL, manifest reconciliation, gates G1–G13 (Phase 4)
docs/                  spec pointer and baseline pin
```

`aasbtech-v3/` may exist in the working directory as an untracked copy of the V3 trees. It is gitignored and is never
part of this repository.

## Prerequisites

- Node `>=22.11 <23` (`.nvmrc`)
- pnpm via corepack: `corepack enable pnpm`
- MySQL 8.0.x for local development (XAMPP is fine; the CLI is at `C:\xampp\mysql\bin`)

## Commands

```bash
pnpm install
pnpm build        # pnpm -r build, topological
pnpm typecheck    # pnpm -r typecheck
```

`apps/web`'s `build` is `tsc --noEmit` until Vite is wired at P3-13; it will become `vite build` then.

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

## Known tooling limitation — record before writing the schema

Prisma cannot express two things the target model requires:

- MySQL `CHECK` constraints (`alert_days <= max_days`, amount ≥ 0, phase-dependent nullability);
- generated columns (`casefile_assignment.active_key`).

Both are added as hand-written DDL inside a `prisma migrate dev --create-only` migration. `prisma/schema.prisma` remains
the source of truth for everything else, and the migration is reviewed like code. Nothing is applied with ad-hoc SQL
against a live database.

## Licence

Internal, proprietary, all rights reserved. See `LICENSE-NOTE.md`.
