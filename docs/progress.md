# Progress summary

**Read this first.** This is the short, current-state view of the build. The full chronological history — every slice,
test count, decision and earlier rationale — is in **`docs/progress-history.md`**. Open the history only when this summary
does not carry the context you need.

**Last updated:** 2026-12-01
**Latest code:** `2346c07` (listing card height fix) after `22752eb` (top-level integrations reviewer module and CI E2E
fix) and `77ea5e6` (Merimen V4 parity). The live UAT host still runs the `a71e284` artifact; the listing fix needs the
next green CI artifact and release.
**Next action:** the owner runs the **midnight reboot test** from `docs/uat-deployment.md` §16, then the Merimen shadow
run and UAT users. V4 is live at **https://v4.aasbtech.com**; V3 remains live at **https://aasbtech.com**.

---

## 1. What is live

- Admin dashboard ADM-0 to ADM-8: users, roles, master data, audit, settings, jobs, sessions, tenant, bulletins.
- Casefile registration, queue, detail, edit, transfers, assignments, transitions, documents and comments.
- Detail-Search, TAT summary, My Tasks, Listing, reports and the acknowledgement letter.
- Fraud tri-state, profile/avatar, Welcome landing, Director scorecard and the navigation shell.
- Monthly claims module (P5-08).
- Merimen V4 parity: ingest, review, duplicate handling, casefile creation on approval and housekeeping.

## 2. UAT environment (live 2026-12-01)

- **V4:** `https://v4.aasbtech.com`, `/var/www/aasbtech-app-v1`, schema `v4`, API `127.0.0.1:8080`.
- **V3:** `https://aasbtech.com`, `/var/www/application/aasbtech`, schema `aasbtech`, port 8090; untouched.
- **Documents:** overlay `/srv/aasb-uat-docs/merged` (lower = production docs, read-only; upper on the volume).
- **Mail:** Mailpit local `127.0.0.1:1025/8025`; no real recipients; SSH tunnel for the inbox.
- **PM2:** V4 `pm2-aasb` + `v4pm2`; V3 `pm2-paandian`; `pm2-root` disabled.
- **UAT admin:** `paandian.uat@aasbtech.com`; password file on the host, not in git.
- **Status:** V4 runs the `a71e284` artifact and is healthy; **listing card fix `2346c07` is not deployed yet**. Reboot
  test pending tonight; Merimen shadow, manager/clerk users and smoke matrix pending.

## 3. Merimen module

**Status:** deployed on the UAT host; **Merimen shadow run pending**. No live SFTP connection has been made. Parser,
movement, idempotency, review/create and housekeeping are implemented and locally verified.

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

1. **Midnight reboot test:** follow `docs/uat-deployment.md` §16. V3 uses `pm2-paandian`, V4 uses `pm2-aasb`, Mailpit
   and the docs overlay are enabled/persisted. If V3 does not return, use the V3 recovery commands in §16.
2. Merimen shadow run from `docs/fixtures/merimen-uat-sample.csv`; keep `MERIMEN_ENABLED=false` and
   `MERIMEN_SOURCE=local`. Run `pnpm merimen:once`, then the dry-run housekeeping.
3. Create UAT adjuster/manager/clerk users and run the smoke matrix.
4. Inspect the Integrations review page as manager/clerk; approve one shadow row.
5. Run the real SFTP smoke test only after the owner provides the UAT credential and approves the connection.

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

- **Reboot test pending tonight.** V3/V4 PM2 units, Mailpit and the docs overlay are enabled; the real reboot has not
  been executed. Use `docs/uat-deployment.md` §16 and the V3/V4 recovery commands.
- Merimen shadow run and the real SFTP smoke test are pending; the SFTP path has not connected to the real server from
  this workspace.
- The first UAT users (adjuster/manager/clerk) and the smoke matrix are pending.
- `docs/deployment.md` and `docs/uat-deployment.md` are the release runbooks.
- Older V4-only features (delete-request notifications, full Merimen SRS scope) remain deferred.

## 8. Document map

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
