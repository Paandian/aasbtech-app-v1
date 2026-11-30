# Merimen integration - V4 patch plan

**Status:** next task. The V4 integration review surface exists, but the SFTP fetch/parse pipeline and the
create-on-approve step are not built. Do this before the UAT deployment.

## Sources of truth

- Original functional spec: `aasbtech-v3/srs/03-functional-spec/15-merimen.md` (flow, mapping, defects, V4 requirements).
- V3 backend modules:
  - `do-backend-v3/app/schedulers/scheduler.js` and `merimenScheduler.js` - hourly schedule, temp/processed/error moves,
    3 retries and a 15-minute wrapper.
  - `do-backend-v3/app/services/MerimenSftpService.js` - SFTP connection and directory handling.
  - `do-backend-v3/app/services/MerimenProcessorService.js` - processor layer.
  - `do-backend-v3/app/utils/csvProcessor.js` - 23-column parser, flexible dates, validation and insert.
  - `do-backend-v3/app/config/sftp.config.js` - environment settings, including the committed password and obsolete KEX.
- V3 review/approval UI: `do-client-v3/src/components/merimen/MerimenDataList.vue`
  (`transformToCasefileData`, single and bulk accept create a casefile, then delete the staged row).
- V3 notes: `do-backend-v3/app/docs/merimen-integration/` (`FILE_NAMING*.md`, `IMPLEMENTATION_SUMMARY.md`,
  `templates/`). The CSV template doc is partly aspirational; the parser and model are authoritative.

## Current V4 state

Already built:

- `integration_batch` and `integration_row` schema, batch/row list, redacted payload detail, approve/reject with a comment
  and admin audit. UI at Admin -> Integrations.
- `jobs.merimen.enabled` setting (default off), exposed under Admin -> System -> Settings -> Scheduled jobs.
- The 171 migrated Merimen rows are in one synthetic batch; 31 refetches were dropped during migration.
- Approve currently **links an existing casefile by trimmed claim number** when exactly one match exists. It never creates
  a casefile, and it still approves a row with no link.

Not built:

- SFTP client, credentials/secrets, host-key verification, modern KEX, hourly worker, file archive/checksum, CSV parser,
  idempotent row upsert, row-level errors, dead-letter handling, manual fetch, scheduler health.
- Approval fields for branch/department/classification/state/place and casefile creation.
- Bulk approve/deny in V4.
- End-to-end tests with a disposable SFTP fixture and CSV samples.

## Patch scope

### 1. Secure SFTP configuration

- Add `ssh2-sftp-client` (or an equivalent maintained client) and `csv-parse`.
- Put host, port, user, password/key, directories and host-key fingerprint in environment variables; never in the repo.
- Require host-key verification; remove `diffie-hellman-group1-sha1` and SHA-1 KEX. Support a key file as well as a
  password.
- Separate UAT credentials/folders from production. UAT must never consume the production inbox.

### 2. Worker pipeline

Implement `apps/api/src/integrations/merimen/` and wire it into the worker behind `jobs.merimen.enabled`:

1. Single-flight hourly run (initial run shortly after boot, then hourly); 15-minute timeout and 3 attempts.
2. Connect, list `incoming/cases`, move each file to `temp`.
3. Read the raw bytes, compute SHA-256 and create an `integration_batch` **before** parsing. Store the archive through the
   existing storage seam. Keep every received file.
4. Parse and validate all rows. A bad row is marked `ERROR` with a readable message; it must not abort the good rows.
5. Upsert by the idempotency key so a re-sent file updates the pending row rather than duplicating it.
6. Move the SFTP file to `processed/cases` on success, or `error/cases` on a whole-file failure; never delete it.
7. Record a `job_run` (`integrations.merimen`) with counts and the last error. Add health information to the admin page.

### 3. Parser and field mapping

Use the V3 parser's accepted headers (case-insensitive, spaces or snake_case) and flexible dates
(`DD/MM/YYYY`, `YYYY-MM-DD`, `D/M/YYYY`, `DD-MM-YYYY`) and times.

Required row identity: `merimen_case_id`, `date_of_loss`, `time_of_loss`. Trim all strings.

Map to V4:

| Merimen                                   | V4 casefile                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| `insurance_claim_no`                      | `claim_no`                                                               |
| `insured_name`                            | `insured_name`                                                           |
| `insured_id_no`                           | `insured_nric_enc` (sealed at rest; never log)                           |
| `insured_tel`                             | `insured_phone`                                                          |
| `insured_veh_reg_no`                      | `vehicle_no` (upper-case)                                                |
| `date_of_loss` + `time_of_loss`           | `date_of_loss` / `time_of_loss`                                          |
| `policy_cover_note_no`                    | `policy_no`                                                              |
| `handling_insurer`                        | `insurer_id` resolved by name                                            |
| `assignment_date`                         | **`insurer_assigned_at`**                                                |
| arrival in V4                             | **`received_at`**                                                        |
| `adj_asg_remarks`                         | `insurer_comment`                                                        |
| `place_of_loss_postcode` + reviewer place | `place_of_loss`, `postcode`, `state_id`, `district_id`                   |
| reviewer choice                           | `branch_id`, `department_id`, `file_classification_id`, handler/assignee |

Do **not** copy V3's `dateOfAssign` conflation. Keep the insurer's assignment date and the firm's receipt date separately.
New files start Genuine, `INTAKE`, unassigned/NEW, with no invented handler.

### 4. Idempotency and history

- Add a tenant-wide unique key on `(tenant_id, external_case_id, claim_no)` (include `claim_action` if the owner confirms
  it is part of the identity). The current `(batch_id, ...)` unique allows cross-batch duplicates.
- Before adding the constraint, deduplicate any rows already in a UAT dump and report them.
- Keep rejected/error rows; never delete staged rows after approval. The row links to the created casefile.
- Audit: `INTEGRATION_BATCH_RECEIVED`, `INTEGRATION_BATCH_PARSED`, `INTEGRATION_BATCH_FAILED`,
  `INTEGRATION_ROW_CREATED_CASEFILE`, plus the existing approve/reject audit.

### 5. Review and approval UI

Extend Admin -> Integrations:

- Batch detail: file name, source, received-at, checksum, row count, status, error, last scheduler run.
- Row detail: all mapped fields, row error, duplicate link, current casefile link.
- Approve flow: require department, classification, branch, handler/assignee and place/state when creating; show what will
  be created. Approve should create the casefile in one transaction and link the row.
- Keep "link only" for rows that already match a casefile; show the matched reference and require confirmation.
- Bulk approve/deny over selected pending rows with a per-row result (same pattern as My Tasks bulk accept).
- A manual **Fetch now** action for super admins, and a last-run/next-run/status panel.

### 6. Permissions

- Keep the V4 admin permissions for the review screen (`integration.view`, `integration.approve`) unless the owner
  explicitly wants the broader V3 roles restored. SRS roles were admin/manager/branch manager/clerk/branch clerk; V4
  decision D7 deliberately narrowed this to admin + super admin.
- The worker is a system actor; no user permission is needed to fetch.
- Approval that creates a casefile must be allowed for the reviewer even when their normal role cannot create files
  directly, because the create is an integration decision. This needs an explicit service rule, not a role-name check.

## Open decisions for the owner

1. **Approval semantics:** SRS says approve creates a casefile; V4 currently links only. Confirm that approve should
   create when no match exists (recommended) and use link-only for an exact match.
2. **Role scope:** keep D7 (admin/super) or restore the SRS reviewer roles (`manager`, `branchmanager`, `clerk`,
   `branchclerk`)?
3. **Claim action:** is `claim_action` part of the idempotency key, or do later actions update the existing file?
4. **Bulk approve:** SRS supports it; confirm it is in the first patch.
5. **SFTP host key:** obtain the production fingerprint and the UAT folder/credentials before enabling the worker.

## Acceptance

- A test CSV dropped into a fixture SFTP inbox creates one archived batch with a checksum and one row per CSV line.
- Re-sending the same file does not duplicate rows; it updates the pending row and reports the duplicate count.
- A malformed row is visible as `ERROR` with a readable message; the rest of the file still imports.
- Approving a pending row with the required fields creates a casefile, links it, keeps the row and writes the audit.
- Approving a row that matches exactly one existing claim links instead of creating a second file.
- The worker never runs when `jobs.merimen.enabled` is false; the switch is visible and audited.
- SFTP credentials are not in git; host-key verification and modern KEX are enforced.
- Tests: parser/date formats, required fields, idempotent upsert, file moves, batch failure, approval create/link,
  duplicate refusal, permission refusal, worker switch.

## Deployment note

UAT must use a separate SFTP folder and credentials and keep `jobs.merimen.enabled` off until the first manual fetch is
watched. The production inbox stays with V3 until cutover. See `docs/uat-deployment.md`.
