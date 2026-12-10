# Progress summary

**Read this first.** This is the short, current-state view of the build. The full chronological history — every slice,
test count, decision and earlier rationale — is in **`docs/progress-history.md`**. Open the history only when this summary
does not carry the context you need.

**Last updated:** 2026-12-10
**Latest code:** `e76fdf3` (deployment docs) after `4f25d5f` (deploy docs), `86c77bf` (Merit footer), `c97c15b` (MySQL
cold-auth fix), `2346c07` (listing card height fix) and `22752eb` (Merimen parity). The live UAT host runs `4f25d5f`;
the Merit footer and listing fix are live. Sign-in verified.
**Next action:** the full UAT smoke matrix from `docs/uat-deployment.md`, then the real Merimen SFTP test with owner
approval. V4 is live at **https://v4.aasbtech.com**; V3 remains live at **https://aasbtech.com**.

---

## 1. What is live

- Admin dashboard ADM-0 to ADM-8: users, roles, master data, audit, settings, jobs, sessions, tenant, bulletins.
- Casefile registration, queue, detail, edit, transfers, assignments, transitions, documents and comments.
- Detail-Search, TAT summary, My Tasks, Listing, reports and the acknowledgement letter.
- Fraud tri-state, profile/avatar, Welcome landing, Director scorecard and the navigation shell.
- Monthly claims module (P5-08).
- Merimen V4 parity: ingest, review, duplicate handling, casefile creation on approval and housekeeping.

## 2. UAT environment (live 2026-12-01, reboot passed 2026-12-02)

- **V4:** `https://v4.aasbtech.com`, `/var/www/aasbtech-app-v1`, schema `v4`, API `127.0.0.1:8080`.
- **V3:** `https://aasbtech.com`, `/var/www/application/aasbtech`, schema `aasbtech`, port 8090; untouched.
- **Documents:** overlay `/srv/aasb-uat-docs/merged` (lower = production docs, read-only; upper on the volume).
- **Mail:** Mailpit local `127.0.0.1:1025/8025`; no real recipients; SSH tunnel for the inbox.
- **PM2:** V4 `pm2-aasb` + `v4pm2`; V3 `pm2-paandian`; `pm2-root` disabled.
- **UAT admin:** `paandian.uat@aasbtech.com`; password file on the host, not in git.
- **Status:** reboot test passed on 2026-12-02. V3, V4, MySQL, Nginx, Mailpit, both PM2 units and the docs overlay all
  returned; V4 `/readyz` is healthy. The host now runs `4f25d5f` (Merit footer, listing card fix, MySQL cold-auth fix).
  Sign-in verified. The stale UAT avatar key was removed. Merimen shadow and manager/clerk review passed; the full smoke
  matrix and real SFTP test remain.

## 3. Merimen module

**Status:** deployed on the UAT host; **shadow run and manager/clerk review passed on 2026-12-02**. No live SFTP
connection has been made. Remaining: the full smoke matrix and the real SFTP test. Parser, movement, idempotency,
review/create and housekeeping are implemented and locally verified.

- Shadow result: one batch / one row ingested from `merimen-uat-sample.csv`; the re-sent file produced **0 rows / 1
  skipped**; housekeeping dry run reported **0** deletions.
- Reviewer result: `uat.manager` approved row **#172** by selecting a department; a new casefile was created for
  `UAT-CLAIM-0001`. `uat.clerk` signed in, saw Integrations without Admin, and opened the queue. The audit feed records
  `INTEGRATION_ROW_APPROVED` by `uat.manager`.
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

## 4. Owner next steps (UAT)

1. Run the full UAT smoke matrix in `docs/uat-deployment.md` §9: casefile list/filters/detail/transitions, documents,
   My Tasks, fraud status, Listing drill-down, Director, claims and reports, profile/MFA, and session reload.
2. Create any remaining UAT adjuster accounts needed by the matrix.
3. Run the real SFTP smoke test only after the owner provides the UAT credential and approves the connection.
4. Record totals, console errors and any missing data against the dump timestamp.

## 5. Confirmed decisions

- Keep Merimen's existing folder and credentials; use modern SFTP KEX first and contact Merimen only if their server
  refuses it.
- UAT uses the shadow folder; V3 stays live until the manual cutover.
- V4 runs as `aasb`; `paandian` is the administrative operator.
- Reviewers: `admin`, `super_admin`, `manager`, `clerk`; no branch manager or branch clerk.
- Idempotency uses `merimen_case_id + claim_no + claim_action`; re-sends skip instead of duplicating.
- Existing email-created casefiles are detected and can be rejected/deleted in bulk; no auto-duplicate creation.
- Fraud status backfills to Genuine; full name is self-editable; Welcome is the post-login landing page.
- Housekeeping defaults above; the job never removes pending rows or audit records.

## 6. Commands and migrations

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

## 7. Open items and risks

- **Full UAT smoke matrix pending.** The reboot, Merimen shadow run and manager/clerk review are complete; the wider
  casefile/claims/reports/documents matrix is next.
- **Real Merimen SFTP test pending.** It requires the owner’s UAT credential and approval; the shadow run used the local
  folder only.
- `docs/deployment/README.md` is the deployment pack; `docs/uat-deployment.md` is the live UAT appendix.
- Older V4-only features (delete-request notifications, full Merimen SRS scope) remain deferred.

## 8. Document map

| Document                                   | Use                                                           |
| ------------------------------------------ | ------------------------------------------------------------- |
| `docs/progress.md`                         | This summary; start here.                                     |
| `docs/progress-history.md`                 | Era-organised history; durable decisions and outcomes.        |
| `docs/archive/README.md`                   | Index and reason for every archived document.                 |
| `docs/archive/progress-history-archive.md` | Original chronological log; only for exact historical detail. |
| `docs/merimen-v4.md`                       | Merimen parity scope, permissions, UAT strategy and cutover.  |
| `docs/uat-deployment.md`                   | Release-specific UAT runbook.                                 |
| `docs/deployment/README.md`                | Deployment pack: dev/prod, fresh/update.                      |
| `docs/migration-plan.md`                   | V3-to-V4 migration and cutover safety.                        |
| `docs/archive/next-implementation.md`      | Archived completed brief; not a progress log.                 |
