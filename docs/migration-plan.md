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

| Environment   | Where        | Database                                                 | App / URL                                                                                     | Email                       | Scheduled jobs                      |
| ------------- | ------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------- |
| Local         | laptop       | MySQL 8 on 3307, `aasbtech_app_v1`; snapshot in `v3_raw` | API 8080, Vite 5173                                                                           | `MAIL_TRANSPORT=log`        | none in V4 yet                      |
| UAT           | same droplet | `v4` schema (restored production dump)                   | `/var/www/aasbtech-app-v1`, `v4.aasbtech.com`, API 8080                                       | log or redirect/allowlist   | **all off by default**; manual runs |
| V3 production | droplet      | `aasbtech` (read-only after freeze)                      | `/var/www/application/aasbtech-20260808` (PM2 `aasbtech-20260808`), `aasbtech.com`, port 8090 | Real SMTP                   | V3 crons stay live                  |
| Cutover       | droplet      | `aasbtech`, `v3_raw`, `v4`                               | Nginx switches the apex to V4                                                                 | V4 SMTP enabled after smoke | enabled deliberately                |

One MySQL instance, three schemas. V3 and V4 are separate PM2 process sets, separate Nginx server blocks, separate
ports. V3 keeps date-stamped release directories under `/var/www/application`; V4 is a single checkout at
`/var/www/aasbtech-app-v1`. The V3 app runs as `paandian` with group access for `www-data`.

**Confirmed on 2026-11-25:** MySQL `8.0.46-0ubuntu0.24.04.5`, `utf8mb4_0900_ai_ci`, `lower_case_table_names=0`,
`@@global.time_zone=SYSTEM`, `@@system_time_zone=+08`. The `aasbtech` database user rejects the guessed password; use
root or the credentials from the V3 app's `.env` for the dump, and create a separate V4 user.

### Local `v3_raw` inventory (2026-11-25)

Restored from production. Exact counts:

| Area       | Counts                                                                                                                            |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Users      | 191 (162 active, 29 inactive; 9 with NULL password, 6 of them active; 2 duplicate-username groups)                                |
| User links | 212 role rows (every user has at least one), 201 branch rows, 488 department rows                                                 |
| Casefiles  | 45,626 (`CLO` 43,090, `INVE` 1,269, `CANC` 698, `ADAC` 202, `NEW` 178, rest < 100)                                                |
| Documents  | 193,633 rows, 192,676 distinct names, 15 non-null types plus empty/NULL; sections 1–4 = 55,909 / 43,714 / 37,207 / 56,795, NULL 8 |
| Claims     | 43,013 claims, 2,307 monthly groups                                                                                               |
| Masters    | 13 branches, 4 departments, 25 classifications, 15 states, 155 districts, 26 insurers, 390 handlers, 108 TAT thresholds           |
| Other      | 1,634 comments, 1,647 monthly notes, 202 Merimen rows, 1,666 refresh tokens (dropped)                                             |

**Docs volume (confirmed 2026-11-25):** `/mnt/volume_sgp1_01/aasb/docs`, flat, **194,637 files**, 149 GB, owner
`paandian:paandian`, mode `775`. The database has 193,633 rows and 192,676 distinct names, so at least 1,961 files do not
match a row by name; the manifest will separate real orphans from missing files. The V4 process user must be able to read
this directory (add `aasb` to the `paandian` group or grant an ACL) without copying it.

The file names in `documents.name` contain no slashes, so the docs directory is flat (confirm on the droplet). Eleven
missing passwords, duplicate usernames and 957 duplicate document-name rows are handled as follows; each becomes a
`migration_issue` row, never a silent fix:

| Finding                                                                                              | Proposed handling                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 16 districts (15 at branch 1, 1 at branch 15) and 9 casefiles at branch 1 reference missing branches | Insert `LEGACY-1` and `LEGACY-15` placeholders so the links survive; flag `MISSING_REFERENCE` for owner review                                                                  |
| 1 handler references a missing insurer                                                               | Quarantine the handler; do not invent an insurer                                                                                                                                |
| 15 documents have no casefile, 1 claim has no casefile                                               | Quarantine; a document without a casefile is already an orphan in V3                                                                                                            |
| 2 duplicate `username` values (`SIMON `, `Shashi`)                                                   | Keep the first, suffix the later rows with `-<id>`, flag `DUPLICATE`; sign-in is by email                                                                                       |
| 9 users have NULL password (6 active)                                                                | Store a valid unusable bcrypt hash, keep `is_active`, flag `NULL_REQUIRED`; they must use password reset                                                                        |
| 957 rows share a document name (790 name groups)                                                     | Preserve valid rows and flag `DUPLICATE`; 8 NULL/empty-name rows and 15 orphan rows are quarantined. Dedupe the 572 same-case/same-section groups after UAT with owner approval |

Still needed from the droplet: the docs root and its file count/layout (flat vs nested) because gate G7 compares
`documents.name` to files. A production dump, the manifest and a rehearsal are stage 2, not today.

### What the duplicate document names are

`documents.name` is the uploaded file's generated disk name (`file-<epoch>-<random>.<ext>`), not a title. A repeated
name means multiple metadata rows refer to the same physical file:

| Groups | Pattern                                 | Reading                                                                          |
| ------ | --------------------------------------- | -------------------------------------------------------------------------------- |
| 572    | same casefile, same section             | Almost certainly an upload/UI retry loop: repeated metadata inserts for one file |
| 207    | same file name on different casefiles   | A shared/copied file, or casefile cloning; preserve                              |
| 10     | same casefile, different sections       | Possibly intentional reuse; preserve                                             |
| 8 rows | NULL/empty name, NULL case/section/user | Empty test rows; quarantine                                                      |

Example: `file-1722331634597.pdf` has 13 rows on casefile `202318`, section 4, uploader 40, all between
2024-07-30 09:27:15 and 09:27:44; the first two carry the type, the rest are blank. `file-1720684605743.doc` has 12 rows on
casefile `200531`, section 3, in six seconds. That is a metadata loop, not 13 documents.

**Naming history.** The old uploader generated `file-<epoch>.<ext>` with no random suffix; two uploads in the same
millisecond produced the same name. Of the 789 duplicate-name groups, **788 use that old form**, with 1,569 duplicate
rows created in 2024 and 47 in 2023. The current uploader appends `-<4 digits>`; only **one** new-format group collides
(two rows, 2026-02-24, likely a retry). That matches the timestamp-collision bug you already fixed. The old groups are
historical and will be preserved and flagged; the owner can review the cross-case ones (207 groups) after UAT.

Default for the ETL: **preserve every valid row** (the migration is lossless), point all of them at the same
`storage_key`, and write one `migration_issue` per duplicate group with decision `PRESERVE`. After UAT, the owner can
dedupe the 572 accidental groups in V4; doing it during the migration would change ids and counts and needs an explicit
decision. The manifest compares **distinct names** to files, so these rows do not inflate the file count.

## 3. Stage 0 — confirm the droplet facts

Already confirmed (2026-11-25):

```text
pm2 app        aasbtech-20260808
script path    /var/www/application/aasbtech-20260808/server.js
exec cwd       /var/www/application/aasbtech-20260808
app owner      paandian:www-data (date-stamped releases under /var/www/application)
dumps          /var/www/application/data-dump
MySQL          8.0.46-0ubuntu0.24.04.5, utf8mb4_0900_ai_ci, lower_case_table_names=0
time zone      @@global.time_zone=SYSTEM, @@system_time_zone=+08
```

Still to confirm: the V3 API port (`ss -ltnp`), which database user the V3 `.env` uses (do not print the password), the
docs volume path and ownership (`stat -c '%U:%G %a %n' /mnt/volume_sgp1_01/aasb/docs`), and whether `/var/www/aasbtech-app-v1`
is the agreed V4 path or should sit next to the V3 releases under `/var/www/application`.

### The time zone trap

V3 runs with `SYSTEM`/`+08` and stores `DATETIME` wall time. V4 stores UTC, and its `@default(now())` columns are
evaluated by MySQL in the _session_ time zone. If V4 inherits `+08`, `created_at` and the app's UTC writes disagree, and
`pnpm db:check` fails on `time_zone`.

Do **not** change the global time zone while V3 is live. V4 pins UTC on every connection instead: `db/connection.ts`
parses `DATABASE_URL` and sets `timezone: 'Z'` plus `initSql="SET time_zone = '+00:00'"`. This is already implemented and
`pnpm db:check` passes. The ETL must do the same, and still uses explicit `CONVERT_TZ(..., '+08:00', '+00:00')` for V3
`DATETIME`. `mysqldump --tz-utc` only fixes `TIMESTAMP` columns; V3's are `DATETIME`, so the conversion is in the
transform, once.

## 4. Stage 1 — build the ETL locally (next task)

- Restore the production dump into a **local MySQL 8** schema called `v3_raw` on port 3307. Do not restore it into
  XAMPP's MariaDB 10.4 `auth_crud`: the dump carries `utf8mb4_0900_ai_ci`, native `JSON` and MySQL 8 DDL that MariaDB
  does not reproduce. Keep the original `auth_crud` as the SRS baseline; a production snapshot belongs in `v3_raw`.
- Implement the 22 load steps from `srs/to-be/03` as `scripts/migrate-v3/`, plus gates G1–G13.
- Build the file manifest/reconciliation early: 1,003 files have no document row and need owner decisions.
- Keep a **one-command reset** for the V4 schema (`v4` on UAT, `aasbtech_app_v1` locally): drop/recreate the schema,
  `pnpm db:deploy`, `pnpm db:seed`. Never reset `aasbtech`; never reset `v3_raw` during a rehearsal unless re-restoring
  the dump.

Exit criteria: every gate passes on the snapshot, the quarantine list is explainable, and the run is repeatable from a
clean schema.

**Progress 2026-11-25.** The first slice is in `scripts/migrate-v3/` and has run against `v3_raw`:

- `config.ts` (source/target schemas, guarded target, UTC), `db.ts`, `helpers.ts` (case-insensitive usernames, +08→UTC).
- `steps/reference.ts` and `steps/users.ts`, with `reset-target.ts` (drops/recreates the target, applies migrations and
  seeds reference data **without** the development admin) and `gates.ts`.
- Loaded: 15 branches (13 + `LEGACY-1`/`LEGACY-15`), 4 departments, 25 classifications, 15 states, 155 districts,
  26 insurers, 389 valid handlers, 108 TAT rows, 191 users, 212 role links, 201 branch links, 488 department links.
- Gates pass: counts, password hashes (0 mismatches), every user has a role. The 6 active NULL-password users have an
  unusable hash and a `NULL_REQUIRED` issue; real duplicate usernames were suffixed and flagged (the 38 trailing-space
  trims are silent).
- `steps/casefiles.ts`: 45,626 casefiles, 125,062 active assignments (ADJUSTER/EDITOR/CLERK) and **558,425** backfilled
  events. Stage bijection G4 is zero mismatches; id range 192,936–238,564; invoice total 48,379,224.02 ties in cents.
- `steps/documents.ts`: **193,618** metadata rows (15 orphan/blank rows quarantined), all 790 duplicate-name groups
  preserved and recorded. Size and SHA-256 stay NULL until the manifest step.
- NRIC encryption verified by field count (7,992 insured / 1,835 driver / 1,641 third party) with per-row AAD
  `casefile:<id>:<field>`.
- `pnpm --filter @aasb/api test` includes a `$2a$` bcrypt case; the super-admin login is `m.paandian@gmail.com` with the
  existing V3 password. The wrong-password path was verified live (403, not 500).
- A local run takes ~195 seconds (including the 194k-line manifest and hash file) and writes **3,335** `migration_issue` rows:
  2,015 orphan files, 789 duplicate document groups, 360 orphaned monthly notes, 50 department/classification
  mismatches, 45 missing files, 31 dropped Merimen refetches, 15 quarantined documents, 9 NULL-password users,
  8 truncated text values, 4 rounded invoice amounts, 3 missing handlers, 2 placeholder branches, 2 suffixed usernames,
  1 archive-only claim and 1 removed SMTP secret.

- `steps/claims.ts`: **43,013** archived claims, **42,546** current claims (one per casefile; the one orphan stays
  archive-only), **2,307** monthly groups preserving every status (1,952 DRAFT / 214 PENDING / 141
  PAYROLL_CLERK_APPROVED), 6,218 frozen Section A lines for non-draft groups, 2 Section B / 5 Section C lines,
  **1,525** notes, 3 attachments. Claim components total 4,489,142.36 in both source and target.
- Monthly approval metadata (7 groups) is preserved in `monthly_claim_group.legacy_approval`; claim notes are attached
  to their monthly group. Both are recorded as decision 26.
- `steps/settings.ts`: 2 settings rows. The SMTP block (including its password) is not migrated; V4 reads `MAIL_*` from
  the environment. Scheduler last-run history is kept under `v3.scheduler_job_status`.
- `steps/merimen.ts`: 202 unprocessed rows dedupe to **171** pending integration rows in one synthetic batch; 31
  refetches are recorded as dropped duplicates. See decision 27.
- `steps/manifest.ts`: streams `data/docs-manifest.tsv.gz` into a temporary table, fills `size_bytes` on every matched
  document row and reconciles both directions. Confirmed 2026-11-25: **194,638** files, **192,668** document keys,
  **192,623** matched, **45** missing, **2,015** orphan files. The 49 metadata rows behind the 45 missing keys are kept
  and flagged `MISSING_FILE`; the 45 are owner-approved broken links (decision 28). The orphan files are listed one per
  `ORPHAN_FILE`. Size and SHA-256 are filled on 193,569 of 193,618 rows; the remaining 49 are exactly the missing files.
- The hash file (`data/docs-sha256.txt`, 194,638 lines, 18.9 MB) loaded in the same step: **192,623** distinct keys
  have a hash, and spot checks match the manifest lines. Size and hash are both NULL or both present (0 mismatches).
  Content hashing also shows **15,927 groups of different filenames with identical bytes** — a post-UAT dedupe
  candidate, not a migration error.

Known loss: the branch holder (BRANCH assignment role) is not in V3. It is not invented; see decision 25. A claim note
loses its claim pointer but keeps its group, author, text and time.

G7 review items: the 45 missing keys are all 2024–early-2025 uploads with no file on the volume and no renamed match
under the newer `-<4 digits>` scheme. They look like files removed after the row was written; the owner accepted them
as flagged broken links (decision 28). The 2,015 orphan files include 2026 uploads made after the database dump and a
`Sample-Bulk-Create.xlsx` template; the owner still needs to decide import/ignore for each group. At the real cutover the
dump, manifest and hash must be taken at the same freeze, which removes the post-dump uploads from the orphan count.

Next: owner review of the orphan-file groups, then a fresh production-dump rehearsal and the full G1–G13, especially
G9–G13 on screens and reports.

### File manifest handoff (do not paste the list)

The manifest is one compressed file created on the droplet and copied across. Hashing 149 GB is a separate, overnight
job and is not needed for the first reconciliation.

```bash
# on the droplet, inside the docs parent directory
cd /mnt/volume_sgp1_01/aasb
find docs -type f -printf '%P\t%s\n' | sort > docs-manifest.tsv
gzip -9 docs-manifest.tsv
ls -lh docs-manifest.tsv.gz        # expect a few MB, not 194k terminal lines

# later, once, in a quiet window (writes ~194k hash lines)
find docs -type f -print0 | xargs -0 -P 2 -n 200 sha256sum > docs-sha256.txt
```

Copy the gzipped manifest to the development machine (adjust the host/user):

```powershell
scp paandian@<droplet>:/mnt/volume_sgp1_01/aasb/docs-manifest.tsv.gz `
  C:\Users\Maruthu\Documents\opencode\aasbtech-app-v1\data\
```

The ETL step will read `data/docs-manifest.tsv.gz` (or an uncompressed `.tsv`), compare `documents.name` to `%P`, fill
`size_bytes`/`sha256` where a hash file is supplied, and report missing files and orphan files in both directions.

## 5. Stage 2 — rehearse on a production dump

Take a read-only dump (or a snapshot) of `aasbtech`, restore it locally or into a scratch schema on the droplet, and run
the same ETL. This is where the real counts, the 1,003 orphan files and the timestamp conversion appear.

```bash
# on the droplet, read-only (root or the V3 app's DB user; never write)
mysqldump --single-transaction --quick --routines --triggers --tz-utc \
  --default-character-set=utf8mb4 --no-tablespaces \
  aasbtech > /var/www/application/data-dump/aasbtech-$(date -u +%Y%m%d).sql

# on the laptop: MySQL 8 on 3307, NOT XAMPP MariaDB
C:\mysql8\bin\mysql -h 127.0.0.1 -P 3307 -u root -e "DROP DATABASE IF EXISTS v3_raw; CREATE DATABASE v3_raw CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
C:\mysql8\bin\mysql -h 127.0.0.1 -P 3307 -u root v3_raw < aasbtech-YYYYMMDD.sql
```

Record the dump date and the source counts next to it. `--tz-utc` fixes `TIMESTAMP` values; V3's columns are `DATETIME`
and still need explicit `CONVERT_TZ` in the transform. Keep the original `auth_crud` as the baseline snapshot.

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

Users on the MySQL instance:

| User                                      | Grants                                                     |
| ----------------------------------------- | ---------------------------------------------------------- |
| `aasb_app` (V4 runtime)                   | ALL on `v4` only                                           |
| `aasb_migrate` (ETL, only during the run) | SELECT on `v3_raw` and `aasbtech`, ALL on `v4`             |
| root                                      | dump/restore and user creation only; never used by the app |

Keep `aasb_migrate`'s password out of the repository and out of the V4 `.env`; the ETL reads it separately.

PM2: never run `pm2 delete all`. V3 is the app named `aasbtech-20260808`; V4 is `aasb-api` and `aasb-worker`. Use
`pm2 startOrReload deploy/ecosystem.config.cjs` so the V3 process is untouched.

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

If you are also restoring a fresh production dump, put it in **`v3_raw` on the local MySQL 8 (3307)**, not in XAMPP's
MariaDB `auth_crud`:

```sql
-- local MySQL 8, once
CREATE DATABASE v3_raw CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
-- then: mysql -h 127.0.0.1 -P 3307 -u root v3_raw < aasbtech-dump.sql
```

Keep `auth_crud` as the original SRS baseline. The V4 app still uses `aasbtech_app_v1`; the ETL will read `v3_raw` and
write `aasbtech_app_v1` locally.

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
