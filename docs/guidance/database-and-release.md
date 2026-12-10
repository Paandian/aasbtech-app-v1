# Database, migration and release

A plain-language card for "which command do I run?". The long versions are in `docs/dev-environment.md` (local database),
`docs/guidance/commands.md` (everyday list) and `docs/deployment/README.md` (the four deployment pathways).

## The four layers

Keep these separate. Most confusion comes from mixing them up.

1. **Database server** - MySQL on port 3307 locally. It owns the data.
2. **Schema** - the shape of the tables. Migrations are committed instructions for changing that shape.
3. **Data** - tenant, roles, permissions, workflow, reference tables, and the migrated V3 casefiles.
4. **Application** - the API, worker and web processes reading the database.

| Change                    | Tool                                                                   |
| ------------------------- | ---------------------------------------------------------------------- |
| Code only                 | restart the dev server                                                 |
| Table shape               | `db:migration` locally, `db:deploy` on a server                        |
| Lookup/role/workflow data | `db:seed`                                                              |
| Casefile data from V3     | `migrate-v3` (local only, destructive reset first)                     |
| Run the app               | `pnpm --filter @aasb/api dev`, `worker`, `pnpm --filter @aasb/web dev` |

## The commands

| Command                           | What it actually does                                                                                                                                            | When                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm db:generate`                | Regenerates the TypeScript Prisma client from `schema.prisma`. **Does not touch the database.**                                                                  | Fresh clone, after pulling a schema change, or when the client is stale.              |
| `pnpm db:validate`                | Checks `schema.prisma` syntax. No database change.                                                                                                               | After editing the schema, before authoring a migration.                               |
| `pnpm db:deploy`                  | Applies **committed migration files**. Keeps existing data. Does not generate the client or seed.                                                                | After pulling a commit with a migration; on staging/production. Safe to repeat.       |
| `pnpm db:migration`               | Authors a **new** migration from schema changes, normalises the SQL, then applies it. Refuses MariaDB.                                                           | Only when you changed the schema. Development machine with MySQL 8. Never production. |
| `pnpm db:migrate`                 | Raw `prisma migrate dev`. May reset the database on drift.                                                                                                       | Avoid; prefer `db:migration` or `db:deploy`. Never production.                        |
| `pnpm db:seed`                    | Upserts the standard dictionary: tenant, roles, permission bundles, workflow, document types, optional seed admin. Idempotent. Does **not** import V3 casefiles. | Fresh database, role/permission changes, or a release.                                |
| `pnpm db:check`                   | Inspects **server settings**: version, collation, SQL mode, time zone, identifier case, UTF-8.                                                                   | After machine setup, MySQL upgrade, or before trusting report output.                 |
| `pnpm exec prisma migrate status` | Asks Prisma whether every committed migration is applied.                                                                                                        | After a reset/deploy, or when the app reports a missing column/table.                 |
| `pnpm db:studio`                  | Opens Prisma Studio, a browser table editor.                                                                                                                     | Spot-checking or editing a row. Not a SQL console.                                    |

## The shortest way to remember

- `db:generate` - update the code's map of the database.
- `db:deploy` - follow already-written migration instructions.
- `db:migration` - write a new instruction and apply it (development only).
- `db:seed` - fill the standard lookup/role/workflow tables.
- `db:check` - inspect the server's settings, not the schema or data.
- `migrate status` - inspect whether the schema instructions are applied.

## Rebuilding the local V3 dataset

These rebuild the **local V4 target** from the V3 snapshot. They are not normal app commands.

```bash
pnpm migrate-v3:reset -- --yes   # drop/recreate the target, migrate, seed without an admin
pnpm migrate-v3                  # v3_raw -> target, then run the gates
```

- `v3_raw` (the source) is never modified.
- `migrate-v3:reset` **destroys V4 data**: users you made, bulletins, comments, audit, test cases.
- Normal development: never run the ETL.
- New local V3 dataset: reset, then migrate.
- Once V4 data matters: never reset; use `db:deploy` and `db:seed`.

## Deployment in one paragraph

A release is: **tested JavaScript artifact -> server checkout -> backup -> overlay -> migrate/seed -> restart -> health
check**. CI builds the artifact; `scripts/deploy/release.sh` overlays it on the matching commit, runs `db:deploy`,
`db:seed`, `db:check`, reloads PM2, and polls `/readyz`. If the health check fails it restores the previous `dist` folders;
migrations are forward-only and are not rolled back.

```bash
# laptop
gh run download <run-id> -n build -D build-artifact
scp -r build-artifact aasb@<host>:/tmp/aasb-build

# server
cd /var/www/aasbtech-app-v1
ARTIFACT_DIR=/tmp/aasb-build REF=origin/main bash scripts/deploy/release.sh
```

## Scenario cheat sheet

| Situation                             | Commands                                                                                                    |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Fresh machine, empty database         | `pnpm install` -> start MySQL -> create `.env` -> `db:generate` -> `db:deploy` -> `db:seed` -> `db:check`   |
| Daily pull, no schema change          | `git pull`; `pnpm install` only if the lockfile changed; restart dev servers. No DB command.                |
| Pull includes a migration             | `pnpm install` -> `db:deploy` -> `db:generate` if the schema changed -> restart API.                        |
| Pull changes roles/permissions        | `db:seed` -> sign in again. Existing sessions pick up permissions on their next request.                    |
| You changed `schema.prisma`           | edit -> `db:validate` -> `db:migration` -> review SQL -> `db:generate` -> commit the migration.             |
| Local database is a mess              | `migrate-v3:reset -- --yes` -> `migrate-v3` -> `prisma migrate status`. Destroys V4 data.                   |
| "Are migrations applied?"             | `pnpm exec prisma migrate status`                                                                           |
| "Is the server configured correctly?" | `pnpm db:check`                                                                                             |
| Deploy a release                      | download artifact -> `scp` -> `release.sh`                                                                  |
| Release fails health check            | `release.sh` restored `dist`; read `pm2 logs`; fix; redeploy. Restore the DB dump only for a bad migration. |
| Site returns 502                      | `pm2 status`, `pm2 logs aasb-api`, `curl 127.0.0.1:8080/readyz`, Nginx error log.                           |
| Restore a database backup             | stop writes -> `gunzip -c <file> \| mysql ...` -> `db:deploy`/`db:seed` as needed -> restart.               |

## Do not

- Run `migrate-v3:reset` or `migrate-v3` on staging/production; the ETL is local.
- Run `db:migration` or `db:migrate` on production. Author locally, apply with `db:deploy`.
- Use `docker compose down -v` unless you want the local database gone.
- Treat `db:check` as proof that migrations are current; use `prisma migrate status`.
- Deploy an artifact and `REF` from different commits.
- Leave `SEED_ADMIN_*` values in a server `.env`.
- Set `MAIL_TRANSPORT=log` in production; the API refuses to boot with `NODE_ENV=production` and log mail.
