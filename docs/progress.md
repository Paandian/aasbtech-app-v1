# Progress — V4 implementation

**Last updated:** 2026-11-24
**Status:** Phase 3 in progress. P3-01 … P3-10 complete; P3-11 next.
**Spec baseline:** `Paandian/srs` @ `ae59511` (see `docs/README.md`)
**Database:** MySQL 8.0.46 — Docker on this machine, portable MySQL 8 on others (`docs/dev-environment.md`)

This file is the implementation state. The SRS `progress.md` and `task.md` describe the _specification programme_ and are
deliberately frozen at the baseline commit; they still say "Phase 3 not started". Read both: the SRS for what the system
must do, this file for what has been built.

---

## 1. Completed

### Repository and toolchain

| Task                    | Evidence                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| P3-01 monorepo          | `package.json`, `pnpm-workspace.yaml`, `README.md`, `LICENSE-NOTE.md`, `.gitignore`                                                       |
| P3-02 workspaces        | `apps/api`, `apps/web`, `packages/contracts`; `pnpm build` green, topological                                                             |
| P3-03 TypeScript strict | `tsconfig.base.json` — strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`             |
| P3-04 lint/format       | `eslint.config.js` (flat, `no-explicit-any` error, import order, no cycles), Prettier 120 cols; `pnpm lint` and `pnpm format:check` clean |
| P3-14 (partial) tests   | Vitest + Supertest wired; see P3-10                                                                                                       |

**Deviation:** P3-03 asked for `paths` aliases. Workspace package names (`@aasb/contracts`) are used instead — one
resolution mechanism that behaves identically in tsc, Vite and Node.

### Schema and data

| Task                  | Evidence                                                                                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-05 schema          | `prisma/schema.prisma` — 41 models, 58 foreign keys, tenant scope on every business table                                                                                                                  |
| P3-06 first migration | `prisma/migrations/20261124103456_init/` applied to MySQL 8.0.46; all 41 tables `utf8mb4_0900_ai_ci`                                                                                                       |
| P3-07 seed            | `prisma/seed.ts` — 1 tenant, 12 roles, 37 permissions, 172 role permissions, 9 phases, 37 transitions (20 actions), 15 document types; second run writes nothing (verified by unchanged `MAX(updated_at)`) |
| P3-08 contracts       | `packages/contracts/src` — 8 modules; the seed imports its permission and phase lists, so there is one definition                                                                                          |

**Deviations from `to-be/00`, all recorded in `docs/decisions.md`:** no `CHECK` constraints, no generated
`active_key` (plain unique column maintained by the assignment service), no stored claim `total`, `snake_case` fields,
no FK on actor columns, three added tables (`idempotency_key`, `migration_issue`, `legacy_claim`).

### API

| Task                        | Evidence                                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-09 skeleton              | `apps/api/src/app.ts` (factory), `server.ts`, `config.ts`, `logger.ts`, `http/`; `/healthz`, `/readyz`; 404 and errors in the standard envelope with a request id |
| P3-10 permissions and scope | `auth/context.ts`, `auth/authenticate.ts`, `auth/require-permission.ts`, `scope/casefile-scope.ts`; 18 unit/integration tests                                     |

Verified behaviour of P3-09 by live request: `GET /api/v1/nope` → `404 {"error":{"code":"NOT_FOUND",...},"request_id":"…"}`
with the same id in the `x-request-id` header; `/readyz` → `{"status":"ready","checks":{"db":"ok"}}`.

P3-10 verified by tests: a caller without the permission gets `403 FORBIDDEN`; no auth context gets `401`; a branch user
with no branch resolves to **match nothing** rather than everything; scope is computed from permissions only — the
function has no access to the request.

---

## 2. Task board (Phase 3)

| ID    | Task                                                         | Status                             |
| ----- | ------------------------------------------------------------ | ---------------------------------- |
| P3-01 | Create the monorepo                                          | done                               |
| P3-02 | pnpm workspaces                                              | done                               |
| P3-03 | TypeScript base config                                       | done                               |
| P3-04 | ESLint + Prettier + import order                             | done                               |
| P3-05 | `prisma/schema.prisma`                                       | done                               |
| P3-06 | First migration                                              | done                               |
| P3-07 | Idempotent seed                                              | done                               |
| P3-08 | `packages/contracts`                                         | done                               |
| P3-09 | API skeleton                                                 | done                               |
| P3-10 | Permission middleware + scope resolver                       | done                               |
| P3-11 | Auth: signin, refresh rotation, logout, reset, optional TOTP | **next**                           |
| P3-12 | Worker + outbox poller + `job_run`                           | not started                        |
| P3-13 | Web shell (Vite, Vue 3, Pinia, TanStack Query, login)        | not started                        |
| P3-14 | CI                                                           | not started (Vitest already wired) |
| P3-15 | Staging deploy script                                        | not started                        |

Phases 4–6 are untouched. `scripts/migrate-v3/` does not exist yet.

---

## 3. Decisions

`docs/decisions.md` holds nine decisions with alternatives and reversal cost. The ones that will surprise a reader:

1. **No CHECK constraints, no generated columns.** Enforced in Zod + services; the one-active-holder rule stays in the
   database as `UNIQUE (active_key)`.
2. **`snake_case` field names.** Prisma output _is_ the API JSON; there is no mapping layer.
3. **Actor references are not foreign keys**, so audit history survives a user hard-delete.
4. **Transfers are assignment operations, not transitions** — a transfer no longer resets the phase.
5. **Table collation is inherited**, never pinned by a migration.
6. **Migrations are authored on MySQL 8 only**; `pnpm db:migration` refuses on MariaDB.

---

## 4. Environment

|                                |                                                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Local DB (Docker machines)     | MySQL 8.0.46 in Docker, port 3307, database `aasbtech_app_v1`                                            |
| Local DB (portable, no Docker) | portable MySQL 8.0.46 on 3307, `lower_case_table_names=1` — `docs/dev-environment.md`                    |
| V3 snapshot                    | XAMPP MariaDB on 3306, database `auth_crud` (31 tables, 44,204 casefiles) — **forever read-only for V4** |
| Parity check                   | `pnpm db:check` — version, collation, `sql_mode`, time zone, `lower_case_table_names`                    |
| Node                           | 22.23.4 (production runs the same)                                                                       |

---

## 5. Open questions (from the SRS, still owned by the project lead)

| #   | Question                                                                                   | Blocks                          |
| --- | ------------------------------------------------------------------------------------------ | ------------------------------- |
| Q-1 | Does a transfer after invoicing move the claim month? Assumption: no.                      | claims slice (P5-08)            |
| Q-2 | Is a volume ratio (closed ÷ received) wanted as a report?                                  | compliance design               |
| Q-3 | Should "unrated" be a visible column?                                                      | compliance design               |
| Q-4 | Keep `reference_no` nullable and unused? Recommendation: yes.                              | already implemented as nullable |
| Q-5 | NRIC encryption at application level? Fields exist (`*_nric_enc`); no encryption code yet. | P3-11 / P5-02                   |
| Q-6 | Who signs the printed acknowledgement letter and claim form?                               | reports                         |
| Q-7 | Migration weekend date; host resize approval.                                              | Phase 4                         |
| Q-8 | Decision on the 1,003 unmatched files.                                                     | Phase 4                         |
| Q-9 | Execute the V3 hotfix backlog or wait for V4?                                              | operations                      |

New for the implementation: **Malay translations** (`name_ms`) for phases, roles and document types are null until the
owner signs off wording.

---

## 6. Next actions

1. **P3-11** — JWT access tokens, refresh rotation in `refresh_token`, logout, password reset, optional TOTP; wire
   `authenticate()` into `createApp` and protect `/api/v1`.
2. **P3-12** — worker process, outbox poller with `SKIP LOCKED`, `job_run` history.
3. **P3-13** — web shell: Vite, Pinia, TanStack Query, login screen, route guard. The design language is taken from
   `Resources/interfere-design-md-full.md`; an HTML mockup precedes the Vue port.
4. **P3-14 / P3-15** — CI and the staging deploy script.

---

## 7. How to resume

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d   # or .\scripts\db\mysql-console.cmd (portable, Windows)
cp .env.example .env
pnpm db:generate && pnpm db:deploy && pnpm db:seed
pnpm db:check
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter @aasb/api dev                      # http://localhost:8080/healthz
```

## 8. Known gaps

- No CI yet; everything above is verified locally (P3-14).
- `createApp` does not mount `authenticate` yet — no verifier exists until P3-11.
- Claims contracts cover groups and receipts only; line-level DTOs come with P5-08.
- `apps/web` is a placeholder that typechecks; no Vite, no Vue, no CSS tokens yet.
- The Prisma CLI's `migrate dev` hangs after applying on this machine; `db:migration` (create-only → normalise →
  apply) and `db:deploy` both work.

---

## 9. Handoff — start here in the next session

**State at handoff (2026-11-24):** P3-01 … P3-10 done. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
`pnpm test` (18 tests), `pnpm build` all green. Nothing in flight.

### First task: P3-11 — authentication

Already in place to build on:

- `authenticate(prisma, verify)` in `apps/api/src/auth/authenticate.ts` takes a `TokenVerifier` — a one-function
  interface `(token) => Promise<{ user_id: bigint } | null>`. Implement it with the JWT library, then mount it in
  `createApp` for `/api/v1`. It already rejects missing tokens, bad schemes, rejected tokens and inactive accounts.
- `refresh_token` table: `token_hash UNIQUE`, `family_id`, `expires_at`, `revoked_at`, `replaced_by_id`.
- `requirePermission` and `resolveCasefileScope` are done; they need no changes for auth.

Required behaviour (srs/to-be/02 "Authentication"):

|                |                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| Access token   | 15 minutes, `Authorization: Bearer`, held in memory on the client — never `localStorage`                          |
| Refresh token  | opaque, hashed in the table, rotated on every use, `httpOnly` `Secure` `SameSite=Lax` cookie                      |
| Reuse          | a replayed refresh token revokes the whole family (`family_id`)                                                   |
| Sign-in errors | one generic `INVALID_CREDENTIALS` for unknown user and wrong password                                             |
| Additions      | logout revokes the family; password reset is single-use; TOTP optional per user (`mfa_enabled`, `mfa_secret_enc`) |

Two decisions to confirm before writing code, then record in `docs/decisions.md`:

1. **JWT library** — recommendation `jose` (ESM-native, actively maintained, no CJS interop games under NodeNext).
   Alternative: `jsonwebtoken` (CJS, default import, more familiar).
2. **NRIC encryption key handling** (SRS Q-5) — application-level encryption is the assumption; the same key-management
   answer applies to `mfa_secret_enc`. Nothing encrypts yet.

### Rules that P3-11 must not break

- Never compare role names; check a permission.
- Never read scope, roles or user id from the query string or body.
- Refresh tokens are stored hashed, never in plaintext, and never logged (pino already redacts the cookie header).

### Then

P3-12 worker + outbox → P3-13 web shell (design language from `Resources/interfere-design-md-full.md`, HTML mockup
before the Vue port) → P3-14 CI → P3-15 staging deploy.
