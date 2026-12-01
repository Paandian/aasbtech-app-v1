# Progress summary

**Read this first.** This is the short, current-state view of the build. The full chronological history — every slice,
test count, decision and earlier rationale — is in **`docs/progress-history.md`**. Open the history only when this summary
does not carry the context you need.

**Last updated:** 2026-12-01
**Latest code:** `22752eb` (top-level integrations reviewer module and CI E2E fix) after `77ea5e6` (Merimen V4 parity).
**Next action:** the owner deploys UAT from **`docs/uat-deployment.md`**. No agent has touched the shared V3 host.

---

## 1. What is live

- Admin dashboard ADM-0 to ADM-8: users, roles, master data, audit, settings, jobs, sessions, tenant, bulletins.
- Casefile registration, queue, detail, edit, transfers, assignments, transitions, documents and comments.
- Detail-Search, TAT summary, My Tasks, Listing, reports and the acknowledgement letter.
- Fraud tri-state, profile/avatar, Welcome landing, Director scorecard and the navigation shell.
- Monthly claims module (P5-08).
- Merimen V4 parity: ingest, review, duplicate handling, casefile creation on approval and housekeeping.

## 2. Merimen module

**Status:** implemented and locally verified; **ready for UAT deployment, not deployed**.

- Parser matches the V3 CSV contract and its date/time rules.
- Files move `incoming/cases → temp → processed/cases` or `error/cases`, with V3-style names and collision suffixes.
- Raw file copy, batch/row history and the idempotency key (`tenant + Merimen case + claim + action`).
- Hourly worker job with the V3 60-second boot grace, no-overlap guard, 15-minute timeout and `job_run`.
- Review either links the matching casefile or creates one through the Add Case service.
- Duplicate summary/filter, bulk reject and bulk delete of duplicate pending rows.
- Housekeeping retention defaults: 90 days processed, 180 error, 365 raw, 365 decided rows.
- **Access:** the module is a top-level `/integrations` page in the main workspace, shown to anyone with
  `integration.view`. `admin`, `super_admin`, `manager` and `clerk` review; branch roles do not. Integration permissions
  no longer open the Admin area, so a manager/clerk sees Integrations without seeing Admin.

**Last CI failure and fix:** the Browser E2E expected a manager not to see an Admin link. The manager had gained
`integration.view`, which was still listed in `ADMIN_AREA_PERMISSIONS`, so the Admin link appeared. Fixed by moving the
module to `/integrations` and removing integration permissions from the admin-area list. The API still serves the queue
under `/admin/integration`; a path-specific guard lets integration permissions through while the rest of `/admin` stays
admin-only. E2E now proves a manager can open Integrations and still cannot open Admin.

## 3. Owner next steps (UAT)

1. Add the DNS `A` record `v4` -> `152.42.220.232` (TTL 300); do not change the apex, `www`, NS or MX records.
2. Deploy V4 on `127.0.0.1:8080` under a **new** Nginx server block `aasb-v4`; never edit the live `aasbtech` file.
   Issue the `v4` certificate with the webroot method, not `--standalone`.
3. Point `DOCS_ROOT`/the Nginx alias at the overlay `/srv/aasb-uat-docs/merged` (lower = production docs, upper = UAT);
   do not copy 149 GB and do not write to the production volume.
4. Restore the signed-off V4 dump into `v4`; run `db:deploy`, `db:seed` (**41 / 181**) and `db:check`.
5. Deploy to the shadow Merimen folder `/var/www/application/csv_inbound_v4`; keep V3 processing the live folder.
6. Keep `MERIMEN_ENABLED=false` and `MERIMEN_SOURCE=local` for the first shadow run.
7. `sudo -u aasb pnpm merimen:once`; verify batch/rows and the processed file name.
8. Run `sudo -u aasb pnpm merimen:housekeeping` (dry run) before any real retention run.
9. Sign in as a manager and a clerk, confirm the **Integrations** menu and the review page.
10. Run the SFTP smoke test only after the owner provides the UAT credential and approves the connection.
11. Follow the rest of **`docs/uat-deployment.md`**.

## 4. Confirmed decisions

- Keep Merimen's existing folder and credentials; use modern SFTP KEX first and contact Merimen only if their server
  refuses it.
- UAT uses the shadow folder; V3 stays live until the manual cutover.
- V4 runs as `aasb`; `paandian` is the administrative operator.
- Reviewers: `admin`, `super_admin`, `manager`, `clerk`; no branch manager or branch clerk.
- Idempotency uses `merimen_case_id + claim_no + claim_action`; re-sends skip instead of duplicating.
- Existing email-created casefiles are detected and can be rejected/deleted in bulk; no auto-duplicate creation.
- Fraud status backfills to Genuine; full name is self-editable; Welcome is the post-login landing page.
- Housekeeping defaults above; the job never removes pending rows or audit records.

## 5. Commands and migrations

```bash
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:deploy
pnpm db:seed
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm merimen:once                 # local/UAT ingest, uses MERIMEN_SOURCE
pnpm merimen:housekeeping         # dry run; add -- --apply to delete
```

Migrations on an older database may include:

- `20261128120000_claim_event`
- `20261128130000_claims_v4_foundation`
- `20261130120000_casefile_fraud_status`
- `20261130130000_user_tat_alerts_toggle`
- `20261201120000_merimen_ingest`

Seed reports **41 permissions / 181 role_permissions**.

## 6. Open items and risks

- The first UAT deployment and SFTP smoke test are owner-only and still pending.
- `docs/deployment.md` and `docs/uat-deployment.md` are the release runbooks.
- The Merimen SFTP path has not connected to the real server from this workspace.
- The local development database contains sample Merimen batches from the parser check; they are development-only.
- Older V4-only features (delete-request notifications, full Merimen SRS scope) remain deferred.

## 7. Document map

| Document                           | Use                                                               |
| ---------------------------------- | ----------------------------------------------------------------- |
| `docs/progress.md`                 | This summary; start here.                                         |
| `docs/progress-history.md`         | Era-organised history; durable decisions and outcomes.            |
| `docs/progress-history-archive.md` | Original chronological log; only for exact historical detail.     |
| `docs/merimen-v4.md`               | Merimen parity scope, permissions, UAT strategy and cutover.      |
| `docs/uat-deployment.md`           | Release-specific UAT runbook.                                     |
| `docs/deployment.md`               | Host setup and every-release steps.                               |
| `docs/migration-plan.md`           | V3-to-V4 migration and cutover safety.                            |
| `docs/next-implementation.md`      | The brief for a specific implementation pass, not a progress log. |
