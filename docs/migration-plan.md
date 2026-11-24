# Migration and cutover plan — V3 → V4

**Status:** agreed direction; Phase 4 (the ETL) has not started. V3 remains live on `aasbtech.com`.
**Companions:** `docs/deployment.md` (how V4 runs), `srs/to-be/03-migration-execution.md` (the 22 load steps and gates),
`srs/09-migration-risk-register.md` (per-table risks).

## 1. Principles

1. **Production is the cutover source.** `auth_crud` is a stale development snapshot (production was 1,373 casefiles and
   5,714 documents ahead at the baseline). It is for building the ETL, not for the real migration.
2. **V3 is never written to.** The dump is restored into `v3_raw`; V4 loads into a separate `v4` schema. V3 keeps
   serving until the Nginx switch and remains available for rollback.
3. **Files stay where they are.** 149 GB / 194,067 files are indexed in place. Copying them is not in the window and does
   not fit the free disk.
4. **Rehearse twice.** The midnight run is the third (or later) execution, with recorded timings, not the first.
5. **Cutover is an Nginx switch on the same host.** No DNS propagation is involved; rollback is switching back.
6. **Non-production is quiet.** No automated email, no production SFTP, no writes to the production document volume.

## 2. Environments

| Environment   | Where        | Database                               | App / URL                                                   | Email                       | Scheduled jobs                      |
| ------------- | ------------ | -------------------------------------- | ----------------------------------------------------------- | --------------------------- | ----------------------------------- |
| Local         | laptop       | MySQL 8 on 3307, `aasbtech_app_v1`     | API 8080, Vite 5173                                         | `MAIL_TRANSPORT=log`        | none in V4 yet                      |
| UAT           | same droplet | `v4` schema (restored production dump) | `/var/www/aasbtech-app-v1`, `v4.aasbtech.com`, API 8080     | log or redirect/allowlist   | **all off by default**; manual runs |
| V3 production | droplet      | `aasbtech` (read-only after freeze)    | `/var/www/aasbtech-v3` (confirm), `aasbtech.com`, API ~8090 | Real SMTP                   | V3 crons stay live                  |
| Cutover       | droplet      | `aasbtech`, `v3_raw`, `v4`             | Nginx switches the apex to V4                               | V4 SMTP enabled after smoke | enabled deliberately                |

One MySQL instance, three schemas. V3 and V4 are separate PM2 process sets, separate Nginx server blocks, separate
ports. Confirm the V3 specifics before building the UAT host (section 3).

## 3. Stage 0 — confirm the droplet facts

Run these read-only commands on the droplet and record the output in this document:

```bash
ls -la /var/www | grep -i aasb
pm2 ls
ss -ltnp | grep -E ':(8080|8090|5173)\b'
mysql -e "SELECT VERSION(), @@collation_server, @@lower_case_table_names, @@global.time_zone, @@system_time_zone;"
df -h / /mnt/volume_sgp1_01
stat -c '%U:%G %a %n' /mnt/volume_sgp1_01/aasb/docs
```

Open questions this resolves: the exact V3 folder spelling, its production port, which user owns the app and the docs
volume, and whether V4's 8080 is free. The spec's facts are 2 vCPU / 3.8 GB, 199 GB volume with 39.9 GB free, MySQL
8.0.46, `+08` system time zone, docs on `/mnt/volume_sgp1_01`.

## 4. Stage 1 — build the ETL locally (next task)

- Load the local `auth_crud` snapshot into a local `v3_raw` schema.
- Implement the 22 load steps from `srs/to-be/03` as `scripts/migrate-v3/`, plus gates G1–G13.
- Build the file manifest/reconciliation early: 1,003 files have no document row and need owner decisions.
- Keep a **one-command reset** for the V4 schema (`v4` on UAT, `aasbtech_app_v1` locally): drop/recreate the schema,
  `pnpm db:deploy`, `pnpm db:seed`. Never reset `aasbtech`; never reset `v3_raw` during a rehearsal unless re-restoring
  the dump.

Exit criteria: every gate passes on the snapshot, the quarantine list is explainable, and the run is repeatable from a
clean schema.

## 5. Stage 2 — rehearse on a production dump

Take a read-only dump (or a snapshot) of `aasbtech`, restore it locally or into a scratch schema on the droplet, and run
the same ETL. This is where the real counts, the 1,003 orphan files and the timestamp conversion appear.

Exit criteria: gates pass on production data; timings recorded; rollback rehearsed once; the runbook commands copied into
this document with the real numbers.

## 6. Stage 3 — UAT on `v4.aasbtech.com`

Deploy V4 to `/var/www/aasbtech-app-v1` with its own PM2 processes, its own `v4` schema (loaded from a production dump),
and an Nginx server block for `v4.aasbtech.com`. The apex stays on V3.

UAT safety rules:

- **All V4 scheduled jobs off.** `jobs.email`, `jobs.tat_alerts`, `jobs.merimen`, `jobs.claims` default false (section 9).
- **Email is log or redirected.** Never real users until the final UAT stage. `MAIL_TRANSPORT=log`, or SMTP with a
  redirect/allowlist so every message lands in a test inbox.
- **Merimen uses a separate SFTP folder and credentials**, or runs in dry-run. It must never read or move the production
  inbox, because V3 is still consuming it.
- **Uploads go to a UAT storage root**, not the production `docs/` volume. V3's files are read-only to V4 in UAT.
- **The claims cron is off**; run it manually through the admin action to test it. It writes to the UAT database only and
  sends no email, but automatic runs would change month states mid-test.
- **V3 keeps its own crons.** TAT alerts at 00:01 MYT still go to real users from V3 during UAT. Do not enable V4's
  equivalents until the final stage, or users receive duplicates.

Test matrix: three roles (adjuster, manager, clerk), casefile list/detail, transitions, document download and hash,
monthly totals, report totals, session reload, password reset via the test inbox, worker send to the test inbox.

Exit criteria: business sign-off on the screens and totals; the quarantine list accepted; the rollback tested.

## 7. Stage 4 — feature parity gate

A cutover is only possible when V4 has the screens the business uses: casefiles, claims/monthly groups, documents,
reports and the admin screens that replace V3. Authentication and the shell are not parity.

The go-live date is set by parity + a green UAT, not by the ETL being ready.

## 8. Stage 5 — cutover night

The full timeline is in `srs/to-be/03` (T-0). In this environment:

| Time (MYT) | Step                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| 00:00      | Nginx serves a maintenance page for `aasbtech.com`; stop V3 app processes (database untouched)        |
| 00:05      | `mysqldump --single-transaction --routines --triggers --tz-utc aasbtech` → `/var/backups/cutover.sql` |
| 00:15      | Restore into `v3_raw`; run the ETL into `v4`                                                          |
| 00:45      | Gates G1–G7, G11–G13; quarantine check                                                                |
| 01:00      | Switch the apex Nginx block to `/var/www/aasbtech-app-v1` and the V4 API; start V4 PM2                |
| 01:05      | Smoke: three logins, three casefiles, one document download + hash, one monthly report                |
| 01:45      | Go/no-go                                                                                              |
| 02:00      | Announce completion; keep V3 stopped/read-only                                                        |

Enable V4 email/TAT/Merimen/claims **after** the smoke passes, one switch at a time, and watch the first runs.

Rollback at any point: point the apex back to V3, remove the maintenance page, restart V3. `aasbtech` was never modified.
Record anything created in V4 during the smoke window and decide whether it must be re-keyed.

## 9. Scheduled jobs and safety switches

V3 facts, verified in the source:

| V3 job                                   | When                                                         | What it does                           | Email?  |
| ---------------------------------------- | ------------------------------------------------------------ | -------------------------------------- | ------- |
| TAT alerts (`transporter.controller.js`) | 00:01 MYT daily, production only                             | Emails cases exactly one day past TAT  | **Yes** |
| Merimen (`app/schedulers/scheduler.js`)  | Hourly, production only                                      | SFTP fetch, parse, upsert              | No      |
| Merimen cleanup (`merimenScheduler.js`)  | 00:00 daily                                                  | Removes old SFTP files                 | No      |
| Claim scheduler (`claimScheduler.js`)    | 1st/6th/12th/19th 00:01, last day 23:59; **runs in dev too** | Creates/activates/locks monthly groups | **No**  |
| Password reset / activation              | User action                                                  | Transactional link                     | Yes     |

Claim scheduler confirmation: it imports no mail module; it only changes `claim_monthly` state. On a UAT copy it is
safe, but it will move groups while you test, so keep it off and run it by hand.

Proposed switches, stored in `setting` and managed from the super-admin screen (Phase 6, permission `admin.jobs` or
`admin.settings`, every change audited):

| Setting key               | Default                              | Effect                                                  |
| ------------------------- | ------------------------------------ | ------------------------------------------------------- |
| `jobs.email.enabled`      | false everywhere; enabled at go-live | Worker may claim EMAIL rows; otherwise they stay QUEUED |
| `jobs.tat_alerts.enabled` | false; enabled at go-live            | TAT producer does not queue notifications               |
| `jobs.merimen.enabled`    | false; enabled at go-live            | No SFTP polling or import                               |
| `jobs.claims.enabled`     | false; enabled at go-live            | No automatic month transitions; manual run remains      |
| `jobs.scheduler.enabled`  | false; enabled at go-live            | Master switch for the worker's cron scheduler           |

Email is still controlled by the deployment environment: `MAIL_TRANSPORT=log|smtp`. UAT should use `log` or an SMTP
redirect/allowlist even if a job is enabled. Password reset is user-initiated and can be tested with the same sink.

Defaults are **off in the seed**, not inferred from `NODE_ENV`. UAT gets quiet by default; production turns each switch on
deliberately during the go-live checklist. That is easier to reason about than guessing from a hostname.

## 10. Email strategy

| Stage      | Transport                 | Recipients                                       |
| ---------- | ------------------------- | ------------------------------------------------ |
| Local      | `log`                     | none; reset link in the API log                  |
| UAT early  | `log`                     | none                                             |
| UAT final  | SMTP + redirect/allowlist | test inbox only                                  |
| Production | SMTP                      | real users, after SPF/DKIM and a controlled test |

V3 continues sending TAT alerts during UAT. Either accept the duplicate for the final email test (the user's suggestion)
or keep V4 email off until cutover. Recommended: keep it off, test with a redirect, then enable at go-live.

## 11. Files and storage

- V4 indexes the existing files; it does not copy them. `storage_key` is the relative path.
- UAT reads `/mnt/volume_sgp1_01/...` read-only and writes uploads to a separate root.
- The manifest is built before the window; 1,003 files without a document row are owner decisions, not silent drops.
- The V4 process user needs read access to the volume; V3's files are never modified by the migration.
- Disk: 39.9 GB free on the volume and 12.2 GB on `/`; a full copy does not fit. The dump and scratch schemas fit.

## 12. Identities and time

- V3 passwords are bcrypt cost 8; V4 verifies them (decision 11). No forced reset.
- V3 refresh tokens are not migrated; users sign in once on V4.
- V3 `DATETIME` is `+08` wall time; V4 stores UTC. Convert exactly once in the ETL; gate G11 checks known closures.
- Preserve V3 ids; never renumber.

## 13. Go/no-go checklist

- [ ] G1–G13 pass; quarantine reviewed and signed off
- [ ] Feature parity confirmed by the business
- [ ] Three role logins succeed with migrated hashes
- [ ] A document downloads and its hash matches the manifest
- [ ] One monthly report matches V3 to the cent
- [ ] Rollback tested in rehearsal and again before the window
- [ ] Database backup and docs manifest exist off-host
- [ ] V4 jobs off by default; the enable order is written down
- [ ] SMTP SPF/DKIM ready; UAT email went only to the test inbox
- [ ] Host resized for the rehearsal if needed (2 vCPU/3.8 GB is tight)
- [ ] Client contact and status page ready for the window

## 14. Tonight — run V4 locally, isolated from production

This is already the state of the repository: local MySQL on 3307, `MAIL_TRANSPORT` unset (log), no Merimen/claims/TAT
code in V4 yet, and an empty `notification` table. Nothing in V4 can reach production unless `.env` is changed.

```powershell
# 1. local database
C:\mysql8\bin\mysqladmin -h 127.0.0.1 -P 3307 -u root ping

# 2. confirm .env points at local and mail is log
Get-Content .env
# DATABASE_URL="mysql://root@127.0.0.1:3307/aasbtech_app_v1"
# MAIL_TRANSPORT is absent (defaults to log); no SMTP_* values

# 3. prepare (idempotent)
pnpm install
pnpm db:generate
pnpm db:deploy
pnpm db:seed
pnpm db:check

# 4. three terminals
pnpm --filter @aasb/api dev
pnpm --filter @aasb/api worker
pnpm --filter @aasb/web dev
```

Open <http://localhost:5173>, sign in with the local seed account (`admin@aasb.local` / the value in `.env`). Test:
sign in, reload (session restore), the shell and readiness panel, sign out, forgot password (the link is in the API log),
and optionally MFA enrolment.

The worker idles unless a notification row exists. V4 has no scheduler for Merimen, claims or TAT yet, so nothing fires
at midnight. The only email path is password reset, and it is log-only.

To reset the local database to the empty shell (never production):

```sql
DROP DATABASE aasbtech_app_v1;
CREATE DATABASE aasbtech_app_v1 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

Then `pnpm db:deploy && pnpm db:seed`. The local seed admin is recreated from `SEED_ADMIN_*` in `.env`.

## 15. Open decisions

1. UAT schema name: `v4` (as in the spec); local remains `aasbtech_app_v1`. The ETL takes the target schema as a
   parameter so the same code runs in both.
2. V4 API port on the droplet: 8080 is assumed free; confirm V3 is 8090.
3. SMTP provider, from address, SPF/DKIM ownership.
4. Whether the SMTP redirect/allowlist is an env setting or a super-admin setting.
5. UAT document upload root (a subdirectory on the volume vs `/var/www/.../uat-uploads`).
6. Rehearsal host size: resize to 4 vCPU/8 GB for the run, then decide the production size.
7. Cutover date and the business communication plan.
