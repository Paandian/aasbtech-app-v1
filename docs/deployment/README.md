# Deployment pack

**Last verified:** 2026-12-10

This folder is the **only starting point** for deploying AASB V4. The old combined guide is archived at
`docs/archive/deployment-pre-pack.md`; do not follow it directly.

The four pathways are separate on purpose. Pick one:

| I need to…                                                | Read                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Set up the project on a new development machine           | [01 - Development fresh deployment](01-dev-fresh-deployment.md)                      |
| Pull the latest code onto an existing development machine | [02 - Development release update](02-dev-release-update.md)                          |
| Build a brand-new production/UAT server                   | [03 - Production fresh deployment](03-prod-fresh-deployment.md)                      |
| Release new code to the live V4 server                    | [04 - Production release update](04-prod-release-update.md)                          |
| Run the current UAT host tasks                            | [`docs/uat-deployment.md`](../uat-deployment.md) — UAT appendix, not a fifth pathway |
| Migrate/cut over from V3                                  | [`docs/migration-plan.md`](../migration-plan.md)                                     |
| Follow a release without forgetting a step                | [Release checklist](templates/release-checklist.md)                                  |

The YMM Talent Portal deployment pack is a **layout reference only**. Where the two disagree, this repository and its
existing environment/secret/SSH conventions win.

## Production facts

| Item                    | Value                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| V4 URL                  | `https://v4.aasbtech.com`                                                                             |
| V3 live URL             | `https://aasbtech.com`                                                                                |
| Host                    | DigitalOcean Ubuntu droplet `152.42.220.232`                                                          |
| V4 directory            | `/var/www/aasbtech-app-v1`                                                                            |
| V4 OS user              | `aasb` (service account, **no SSH login**)                                                            |
| Administrative SSH user | `paandian` only                                                                                       |
| V4 Node                 | nvm `v22.23.4` under `/home/aasb/.nvm`                                                                |
| V4 pnpm                 | corepack `pnpm@12.23.0`                                                                               |
| V4 PM2                  | `pm2-aasb`; apps `aasb-api`, `aasb-worker`                                                            |
| V4 API                  | `127.0.0.1:8080`                                                                                      |
| V4 schema               | MySQL `v4`, user `aasb_app` (not root)                                                                |
| V3 directory/process    | `/var/www/application/aasbtech`, PM2 `aasbtech-20260808`, port 8090                                   |
| V3 schema               | MySQL `aasbtech`                                                                                      |
| Documents               | V4 overlay `/srv/aasb-uat-docs/merged`; production lower `/mnt/volume_sgp1_01/aasb/docs` is read-only |
| Mail                    | Mailpit on `127.0.0.1:1025/8025` for UAT; SMTP test sink only                                         |
| Backups                 | `/var/backups/aasb`                                                                                   |
| Git remote              | `github.com:Paandian/aasbtech-app-v1.git`                                                             |
| Secrets                 | `/var/www/aasbtech-app-v1/.env`, mode `600`, never in git                                             |
| CI                      | GitHub Actions verifies and uploads a `build` artifact; **no auto-deploy**                            |

## The rules that prevent incidents

1. **Back up before anything that changes data.** The MySQL schema and document volume are the only things git cannot
   rebuild. Check the backup before proceeding.
2. **Never run `db:reset`, `migrate-v3*`, `db:migration` or an ETL on the shared host.** A release uses
   `pnpm db:deploy`; `db:seed` is idempotent reference data. Migrations are forward-only.
3. **Deploy the tested artifact, not a server-side rebuild.** CI uploads `apps/api/dist`, `apps/web/dist` and
   `packages/contracts/dist`; the artifact and `REF` must be the same commit.
4. **V3 and V4 are separate.** Different directory, OS user, PM2 daemon, schema, port, Nginx site and document view.
   Never use `pm2 restart all` or `pm2 delete all`; `pm2 ls` as `paandian` does not show `aasb`'s apps.
5. **Only `paandian` has SSH.** `aasb` is a service account. V4 commands run through
   `sudo -u aasb -H bash -lc 'source ~/.nvm/nvm.sh && …'` or the `v4pm2` wrapper.
6. **Secrets stay on the host.** `.env` is mode `600`; the GitHub deploy key is read-only; Mailpit is loopback-only.
   Never paste passwords, SMTP credentials or deploy keys into chat or commit them.
7. **No agent-driven SSH by default.** The agent must not connect to or run commands on a shared/production host unless
   the owner explicitly asks for that in the turn. The default is a copy-paste command sequence and a wait for the
   owner's output.

## What is different from the YMM reference

- This project uses **pnpm workspaces**, Prisma migrations, a separate API/worker and an Nginx-served Vite build.
- The deploy user is `aasb`; the administrative SSH user is `paandian`.
- The database is `v4` with `aasb_app`; the live V3 schema is `aasbtech`.
- The document volume is an **overlay**, not a copy; V4 writes only to the upper layer.
- Releases use a **CI artifact**; there is no `db:init`, `db:migrate-all`, `npm ci` server build or automatic deploy.
- UAT has a local Mailpit sink; production uses SMTP only after cutover approval.

## Supporting documents

- [`docs/dev-environment.md`](../dev-environment.md) — Windows machine, Docker/portable MySQL details.
- [`docs/uat-deployment.md`](../uat-deployment.md) — current UAT host log and UAT-specific steps.
- [`docs/migration-plan.md`](../migration-plan.md) — V3→V4 ETL, UAT and cutover.
- [`docs/merimen-v4.md`](../merimen-v4.md) — Merimen folder, permissions and shadow/SFTP strategy.
- [`docs/decisions.md`](../decisions.md) — why the stack and safety choices are what they are.
