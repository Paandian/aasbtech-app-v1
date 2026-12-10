# Progress — era history

**Read `docs/progress.md` first.** That is the short current-state summary. This file is the middle layer: the build
grouped into eras, with each era's outcome, durable decisions and verification. **`docs/archive/progress-history-archive.md`**
holds the original unfiltered chronological log; open it only when an era entry points you there for exact detail.

**How to maintain this file**

- Append new work to the **current era** below. Do not append a new top-level section for every slice.
- When an era closes, rewrite its entry to the same shape as the earlier eras: outcome, decisions, verification, and a
  pointer to the archive section or source document.
- Keep the timeline table current. The summary stays short; this file may grow, but only by eras.
- If an old era becomes irrelevant, compress it further rather than deleting the pointer to the archive.

## Timeline at a glance

| Era                                  | Dates            | Outcome                                                                        |
| ------------------------------------ | ---------------- | ------------------------------------------------------------------------------ |
| 0. Foundation                        | 2026-11-24 to 25 | Monorepo, auth, permissions, schema, design system, first API/web shell        |
| 1. V3 migration                      | 2026-11-25 to 26 | Staging import, reference data, 45k casefiles and documents, parity gates      |
| 2. Casefile lifecycle and admin      | 2026-11-26 to 27 | Read/edit/create/transfers/documents/transitions, ADM-0 to ADM-8               |
| 3. Claims, notifications and reports | 2026-11-28 to 30 | Claims V4, bell/email queue, TAT digest, 17 reports and the letter             |
| 4. UI and feature completion         | 2026-11-30       | Fraud tri-state, profile, Welcome/TAT, My Tasks, Listing, Director, navigation |
| 5. Merimen V4 parity                 | 2026-12-01       | Ingest, review/create, duplicates, bulk actions, housekeeping, SFTP adapter    |
| 6. Reviewer access, CI and docs      | 2026-12-01       | Top-level integrations module, CI E2E fix, summary/history split               |
| 7. UAT live and reboot passed        | 2026-12-01 to 02 | V4 live on v4.aasbtech.com, V3 untouched; reboot and cold-auth fix verified    |

---

## Era 0 — Foundation (2026-11-24 to 25)

**Outcome:** a working pnpm monorepo with the product's technical shape fixed before feature work.

- `apps/api` (Express 5, Prisma 7, MySQL 8), `apps/web` (Vue 3, Vite), `packages/contracts` (Zod schemas shared by both).
- JWT access/refresh auth, TOTP MFA, invitation/reset tokens, permission-based roles and branch scopes.
- Schema and seed for tenants, users, roles, permissions, casefiles, documents, workflow definitions and reference data.
- `design.md` became the canonical design system; dialogs, tables, form fields and the shell were established here.
- CI from the start: typecheck, lint, format, migrate, seed, parity, unit tests, Playwright, build.

**Standing technical decisions made here**

- No database `CHECK` constraints and no generated columns; validation lives in Zod and services. The one-active-holder
  rule stays as `UNIQUE (active_key)`.
- `snake_case` everywhere; Prisma output is the API JSON, with no mapping layer.
- Actor references are not foreign keys, so audit history survives a user hard-delete.
- Transfers are assignment operations, not workflow transitions.
- Table collation is inherited, never pinned by a migration.
- Migrations are authored on MySQL 8 only; `pnpm db:migration` refuses MariaDB.
- NRIC and TOTP secrets are encrypted with AES-256-GCM; NRIC reveal is a separate permission and audit event.

**Detail:** archive `## 1. Completed` → _Repository and toolchain_, _Schema and data_; `docs/decisions.md`.

## Era 1 — V3 migration and staging (2026-11-25 to 26)

**Outcome:** the V3 data could be loaded into a disposable `v3_raw` schema and promoted to V4 with gates.

- `scripts/migrate-v3/` became the staging pipeline: raw load, reference data, users, casefiles, assignments, events,
  documents, claims and settings.
- First full stage: **191 users**, **45,626 casefiles**, **125,062 assignments**, **558,425 events**, **193,618
  documents**, **43,013 legacy claims**, **2,307 monthly groups** and **171 Merimen rows**.
- G7 file audit: **193,569** downloadable rows carry size and SHA-256; **2,015** orphan files were reviewed; the **45**
  missing files were accepted as broken links.
- `pnpm db:check` proves MySQL version, collation, `sql_mode`, time zone and `lower_case_table_names` parity.
- The production dump and `v3_raw` snapshot were carried on the office PC; `data/` is gitignored and stays PII-only.

**Decisions**

- V3 remains the live production system; V4 is staging/UAT only until the owner's manual cutover.
- No `db:reset` or V3 migration authoring against a shared or hosted database.
- The V3 document volume is mounted/read, never copied wholesale.

**Detail:** archive `## 1. Completed` → _Phase 5_, _Deploy_, _Phase 4 planning_; `docs/migration-plan.md`.

## Era 2 — Casefile lifecycle and admin (2026-11-26 to 27)

**Outcome:** the casefile module became usable end to end, and the admin dashboard reached ADM-8.

- Casefile list, sortable queue, detail cards, edit, documents (read/download/upload/delete), comments and activity.
- Workflow transitions with permission checks, assignee pickers and complete-investigation claim capture.
- New casefile creation with the V3 field set and the `REGISTERED` event.
- Branch handoff: HQ assigns a branch, the receiving branch accepts, and the assignment history stays visible.
- Admin ADM-0 to ADM-8: layout, overview, users/invitations, roles, master data, global audit, system operations,
  tenant profile, bulletins, sessions, storage/status.
- The committed Playwright admin flow was added and still covers the admin write path, casefile registration, notices,
  audit and the super-only boundary.

**Decisions**

- Only branch manager/clerk may accept a branch; assignees must match the role being assigned.
- HQ-only creation and branch assignment; a branch may not create or move a file to another branch.
- Role bundles are code, not free-form; route checks use permissions, never role names.
- A short numeric breadcrumb retains the full casefile reference.
- The single AASB firm removed the multi-tenant workspace label from the sign-in page.

**Verification:** unit tests, the admin Playwright flow and the first CI/E2E fixture correction (the reference endpoint
was empty without a V3 ETL run).

**Detail:** archive `### Phase 5 - read-only casefiles`, `### Admin dashboard`, `### Web`; `docs/archive/admin-dashboard-plan.md`.

## Era 3 — Claims, notifications and reports (2026-11-28 to 30)

**Outcome:** the monthly claims module, the notification queue and the compliance reports landed.

**Claims V4**

- Groups, processing months, Section A/B/C, PRE-DRAFT/DRAFT states, current-month forecasts and stage locks.
- Manager and payroll review, unlock/correction windows, PENDING transfer, bookkeeping and the section editors.
- Claim documents and payment proofs, the PDF claim report, settings/retention and the legacy-line ETL backfill.
- Claims calendar: day-1 activation and the 1/6/9/13 transitions, behind `jobs.claims.enabled`.

**Notifications**

- One queue producer writes a BELL row and an email row; the bell, unread badge, mark-all-read and dialog are live.
- Branch and stage notices for casefiles; TAT digest per adjuster and branch manager after 00:01 Malaysia.
- Job switches: `jobs.merimen.enabled`, `jobs.tat_alerts.enabled` and `jobs.claims.enabled`.

**Reports and queues**

- All **17** V3 compliance reports with filters and `.xlsx` output, plus the server-side acknowledgement letter.
- Listing by department/branch with stage cards and queue drill-down; TAT acknowledgement and My Tasks.

**Decisions**

- Claims V4 follows `docs/claims-v4.md`, not the old V3 claims SRS.
- `jobs.claims.enabled` defaults on so production behaviour does not change on deploy; UAT switches it off.
- TAT/Merimen job switches default off.
- Notifications remain one switch for both bell and email.

**Detail:** archive `## 1. Completed` table rows for claims, notifications and reports; `docs/claims-v4.md`,
`docs/archive/admin-dashboard-plan.md`.

## Era 4 — UI and feature completion (2026-11-30)

**Outcome:** the 2026-11-30 feature pass closed the visible product gaps before Merimen/UAT.

- Fraud tri-state on casefiles, backfilled to **Genuine**; new files default Genuine; clerks and branch clerks can flag.
- Self-service profile, avatar upload/replace/remove, password change and MFA.
- `/welcome` as the post-login landing page, sequenced TAT and bell dialogs, acknowledgement-only TAT dialog.
- My Tasks with bulk/per-row accept and partial results.
- Listing with department/branch tabs and persisted choice.
- Director macro scorecard at `/director` behind `dashboard.director.view`.
- Navigation shell: labelled desktop side nav plus icon top bar; the mobile drawer is the single primary nav.
- Shell consistency: shared breadcrumb, page spacing and status chips.

**Decisions**

- Welcome is the default landing page; `/` redirects there and `/casefiles` stays the working queue.
- TAT/bell dialogs are sequenced, never stacked.
- Full name is self-editable; fraud status backfills to Genuine.
- Director dashboard is a decision-maker scorecard, not a casefile list.

**Verification:** 443 API and 56 web tests at the time; the navigation and fraud slices are covered by unit and E2E
checks. Seed then reported 41 permissions / 177 role_permissions.

**Detail:** archive `## 6. Next actions` → _Next implementation backlog_, and the dated rows in `## 1. Completed`.

## Era 5 — Merimen V4 parity (2026-12-01)

**Outcome:** the last pre-UAT functional gap is implemented locally and ready for the owner's shadow deployment.

- Parser matches the V3 CSV contract, including header aliases, date/time formats and whole-file rejection.
- Local and SFTP sources move `incoming/cases → temp → processed/cases` or `error/cases`, with V3 names and collision
  suffixes.
- Raw copy, batch/row history, SHA-256 and the idempotency key (`tenant + Merimen case + claim + action`).
- Hourly worker job with a 60-second boot grace, no-overlap guard, 15-minute timeout and `job_run`.
- Review links an existing casefile by claim number or creates one through the Add Case service.
- Duplicate summary/filter, bulk reject and bulk delete of duplicate pending rows.
- Housekeeping preview/run and daily job; defaults 90/180/365/365 days.
- Modern SFTP KEX is tried first; legacy algorithms are deliberately not enabled.

**Verification:** the supplied 8,397-byte sample produced **28 rows + 1 in-file duplicate**; re-sending it skipped all
**29** rows. API tests reached 508, web 58; typecheck, lint and build green. Migration
`20261201120000_merimen_ingest`; seed **41 permissions / 181 role_permissions**.

**Decisions**

- Keep Merimen's existing folder and credentials; UAT uses `/var/www/application/csv_inbound_v4`.
- V4 runs as `aasb`; `paandian` is the administrative operator.
- Reviewers are admin, super admin, manager and clerk; branch roles are excluded.
- Existing email-created casefiles are a warning, not an auto-create; the reviewer decides.
- Do not implement the full Merimen SRS (images, extra statuses, full DLQ) before UAT.

**Detail:** `docs/merimen-v4.md`; archive `## 2026-12-01 late` and the Merimen rows in `## 1. Completed`.

## Era 6 — Reviewer access, CI and documentation (2026-12-01, current)

**Outcome:** the integration queue is a workspace module for reviewers, CI is green locally, and the progress docs are
layered.

- Integrations moved from `/admin` to a top-level **`/integrations`** page and primary/side nav item.
- `integration.view` / `integration.approve` removed from `ADMIN_AREA_PERMISSIONS`; a manager or clerk now sees
  Integrations without the Admin link.
- The API keeps `/admin/integration/*`; a path-specific guard admits integration permissions while the rest of `/admin`
  remains admin-only. `/admin/overview` stays closed to integration-only reviewers.
- Browser E2E now proves the manager sees Integrations, opens it, and still cannot see Admin.
- UAT runbook aligned to the live host: `v4` DNS record, a separate `aasb-v4` Nginx site, webroot certificate (no Nginx
  stop), overlay document root `/srv/aasb-uat-docs/merged`, the Merimen shadow folder and the SMTP test sink.
- Runtime isolation confirmed: V4 uses `aasb`'s nvm Node 22.23.4, while `/usr/bin/node` is v18 and the login shell still
  resolved it. V4 commands must `source ~/.nvm/nvm.sh`; PM2 daemons are per user. Reboot requires `pm2 save` plus the
  `pm2-aasb` systemd unit, and the docs overlay is persisted in fstab.
- Documentation hierarchy: `progress.md` (summary) → `progress-history.md` (eras) → `progress-history-archive.md` (raw).

**Verification:** API **509** tests, web **58**, Browser E2E **4 passed**, typecheck/lint/build green. Commit `22752eb`
plus the progress-doc commit.

**Next:** owner UAT deployment. The deployment runbook is `docs/uat-deployment.md`; the Merimen shadow/SFTP steps are
in `docs/merimen-v4.md`.

---

## Era 7 - UAT live and reboot passed (2026-12-01 to 02, current)

**Outcome:** V4 is live on `v4.aasbtech.com` on the shared V3 host; V3 is still serving the apex. The reboot test and the
Merimen shadow/reviewer checks passed; the remaining gate is the full UAT smoke matrix and the real SFTP test.

- DNS `v4` A record -> `152.42.220.232`; separate Nginx `aasb-v4` site; webroot certificate and a successful ACME
  renewal dry-run.
- V4 runs as `aasb` from `/var/www/aasbtech-app-v1`, schema `v4`, API `127.0.0.1:8080`; 45,630 casefiles and 171 pending
  Merimen rows restored from the V4 dump; seed **41 / 181**; `db:check` passed.
- Documents are an overlay on `/srv/aasb-uat-docs/merged`; lower is the production docs volume (read-only), upper is on
  `/mnt/volume_sgp1_01/aasb/uat-overlay`; fstab includes the volume dependency.
- Mailpit is a local systemd service on `127.0.0.1:1025/8025`; the UAT admin is `paandian.uat@aasbtech.com`.
- V4 PM2 is `pm2-aasb` with the `aasb` nvm paths and `/usr/local/bin/v4pm2`; V3 is `pm2-paandian` with the corrected
  `paandian` nvm PATH. Empty `pm2-root` was disabled. Dumps are saved for both.
- The laptop is a tester/client, not a second deployment; testers use `https://v4.aasbtech.com` and an SSH tunnel only
  for Mailpit.
- Reboot on 2026-12-02: V3, V4, MySQL, Nginx, Mailpit, both PM2 units and the overlay returned. V3 served 200; V4
  `/readyz` initially 503 because MySQL 8 `caching_sha2_password` needed the RSA public key after its auth cache went
  cold. `c97c15b` sets `allowPublicKeyRetrieval: true`; after deploy `/readyz` was healthy and login worked.
- `2346c07` fixes the Listing group cards; the web bundle was rebuilt on the host and the fix is live.
- `86c77bf` replaces the retired orange Merit logo/link with the approved inline `Built by merit Techlab` footer credit
  (no link, 18px desktop / 16px narrow). It was deployed to UAT with `4f25d5f`; sign-in verified after the release.
- Release update on 2026-12-10: host moved from `c97c15b` to `4f25d5f`; the footer and listing fix are live.
- Documentation compaction on 2026-12-10 moved the raw log, completed admin/feature briefs, the Merimen patch plan and
  the superseded claims assumptions into `docs/archive/` with an index; no content was deleted.
- Deployment documentation split into the four pathways under `docs/deployment/` (dev/prod, fresh/update), with a
  release checklist and the live UAT runbook as an appendix. The no-direct-SSH rule is recorded in `AGENTS.md` and the
  deployment pack.
- The UAT admin’s stale avatar key was removed; the `/account/photo` 404s stopped.
- Merimen shadow run on 2026-12-02: `merimen-uat-sample.csv` produced 1 batch / 1 row; the re-sent copy produced
  **0 rows / 1 skipped**; housekeeping dry run reported **0** deletions.
- Manager/clerk review on 2026-12-02: `uat.manager` approved row **#172** by selecting a department; a new casefile was
  created for `UAT-CLAIM-0001`. `uat.clerk` signed in and confirmed Integrations without Admin. The audit feed records
  `INTEGRATION_ROW_APPROVED` by `uat.manager`.

**Pending:** full UAT smoke matrix, real Merimen SFTP test.

**Detail:** `docs/uat-deployment.md` §16-17 and the live deployment log; `docs/deployment/README.md` and `docs/deployment/04-prod-release-update.md`; the cold-auth
troubleshooting row.

---

## Standing constraints

- **Never** connect to or automate the shared V3 host; the first UAT deployment is owner-driven.
- Never run `db:reset`, `migrate-v3*` or authoring migrations on a shared/hosted database.
- Check permissions, never role names, for access decisions. Never read scope, roles or a user id from the request
  query or body.
- Keep `data/` gitignored; it holds production PII.
- Keep V3 live and untouched until the owner performs the cutover.
- Keep the summary short; durable detail belongs in this file; exact historical noise belongs in the archive.

## Where to find detail

| Need                                          | Open                                                  |
| --------------------------------------------- | ----------------------------------------------------- |
| Current state, next action, commands          | `docs/progress.md`                                    |
| Durable decisions and era outcomes            | this file                                             |
| Exact old test counts, bugs, superseded plans | `docs/archive/README.md`, then the linked file        |
| Merimen scope and UAT strategy                | `docs/merimen-v4.md`                                  |
| Release/UAT steps                             | `docs/deployment/README.md`, `docs/uat-deployment.md` |
| Migration and cutover safety                  | `docs/migration-plan.md`                              |
| Technical decisions with alternatives         | `docs/decisions.md`                                   |
