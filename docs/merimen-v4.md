# Merimen V4 parity plan — 2026-11-30

**Status (2026-12-02):** ingest, review, duplicate handling and housekeeping are implemented. The UAT shadow run and the
manager/clerk review checks passed on 2026-12-02. No live SFTP connection has been made; the real SFTP smoke test remains
owner-driven.

The goal is to make V4 behave like V3 for the existing Merimen feed before UAT, not to implement the full Merimen SRS.
V3 remains the production source of truth until the owner performs the manual UAT/cutover run.

## Implementation status — 2026-12-01

| Slice                                                     | State                  | Where                                                                                              |
| --------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------- |
| CSV parser with V3 headers and date/time rules            | done                   | `apps/api/src/integrations/merimen-parser.ts`                                                      |
| Local/SFTP source, temp move, collision suffixes          | done                   | `apps/api/src/integrations/merimen-source.ts`                                                      |
| Batch/raw copy, idempotency key, existing-casefile match  | done                   | `apps/api/src/integrations/merimen-ingest.ts`                                                      |
| Hourly worker job with 15-minute timeout and `job_run`    | done                   | `apps/api/src/integrations/merimen-job.ts`, `worker.ts`                                            |
| One-shot ingest for local/UAT                             | done                   | `scripts/merimen-once.ts` (`pnpm merimen:once`)                                                    |
| Approval creates or links the casefile                    | done                   | `apps/api/src/admin/integrations.ts`                                                               |
| Duplicate summary, bulk reject, bulk delete of duplicates | done                   | integrations service + view                                                                        |
| Housekeeping preview/run and daily job                    | done                   | `merimen-housekeeping.ts`, `scripts/merimen-housekeeping.ts`                                       |
| Reviewer permissions                                      | done (seed)            | `integration.view`/`integration.approve` on clerk and manager bundles; removed from branch bundles |
| Reviewer access                                           | done                   | top-level `/integrations` page + nav; Admin stays closed to integration-only reviewers             |
| UAT shadow run and manager/clerk approval                 | done 2026-12-02        | 1 row; re-send skipped; `uat.manager` approved row #172 and created `UAT-CLAIM-0001`               |
| SFTP smoke against Merimen                                | pending owner/UAT host | no live connection made                                                                            |

Local verification: the 8,397-byte `PROCESSED_20260424_1607.csv` sample produced 28 rows and 1 in-file duplicate.
The first attempt failed on the sample's unbalanced quote in `Adj Asg. Remarks`; the parser now uses `relax_quotes`,
which is the V3-tolerant behaviour, and the file moved to `processed/cases`.

## 1. V3 behaviour — verified

Your description is correct, with a few details worth recording:

- The scheduler runs **hourly at minute 0** (`0 * * * *`), only when `NODE_ENV=production`, starts **60 seconds after
  boot**, has a **15-minute timeout**, and skips a run while the previous one is still processing.
- It reads only regular `.csv` files (case-insensitive extension) from
  `/var/www/application/csv_inbound/incoming/cases`.
- Each file is moved to `temp/<timestamp>.csv`, parsed, then:
  - success â†’ `processed/cases/PROCESSED_YYYYMMDD_HHmm.csv`
  - parse/validation/processing failure â†’ `error/cases/ERROR_YYYYMMDD_HHmm_<original>.csv`
  - collisions get `_1`, `_2`, â€¦ suffixes.
- The `merimen/` directory is **not referenced** by the scheduler or config. It is legacy/unused, as you suspected.
- The CSV must contain `Merimen Case ID`, `Date of Loss` and `Time of Loss`. Date formats accepted:
  `DD/MM/YYYY`, `YYYY-MM-DD`, `D/M/YYYY`, `DD-MM-YYYY`; time formats `HH:mm`, `H:mm`, `HH:mm:ss`.
  One invalid row rejects the whole file before any row is inserted.
- Valid rows are inserted into `merimen_data` with `status = NEW`, `is_processed = false`, `processing_attempts = 0`.
  V3 uses `create`, so re-sent files create duplicate staged rows. Insert failures are counted but the file can still
  move to `processed`.
- Approval happens in the V3 **browser**: the reviewer chooses branch, handler, state, place of loss, department and
  classification; the browser creates the casefile through the normal casefile API and then deletes the staged
  `merimen_data` row. There is no server-side conversion/audit path.
- V3 has no raw-file archive beyond the moved CSV, no batch/row history after deletion, and no dead-letter record of
  the failed rows.

## 2. V4 foundation that already exists

- `integration_batch`: source, file name, storage key, SHA-256, received time, row count, status
  (`RECEIVED|PARSED|PARTIAL|FAILED`), error.
- `integration_row`: external case id, claim number, JSON payload, status
  (`PENDING|APPROVED|REJECTED|ERROR`), error, review comment, reviewer, processed time, linked casefile.
- Admin â†’ Integrations: batches, rows, redacted payload detail, approve/reject, audit.
- `jobs.merimen.enabled` switch, default off.
- Approval currently **links an existing casefile by claim number** when exactly one match exists. It does **not**
  create a casefile and it has no review-field editor. _(Updated 2026-12-01: approval now creates through the Add Case
  service when there is no match; the review dialog collects department, insurer, assignment date and place of loss.)_

## 3. Target parity for UAT

Keep V3's external contract and folder layout, but move the work into the V4 worker and server:

1. **Hourly worker job** (`aasb-worker`, not the API process):
   - hourly at minute 0, no overlap, 15-minute timeout;
   - source path configurable (`MERIMEN_INCOMING_DIR`);
   - production gate `jobs.merimen.enabled` plus `MERIMEN_ENABLED`;
   - one-shot command for UAT/rehearsal, e.g. `pnpm merimen:once -- --source <dir>`.
2. **File handling**:
   - list only `.csv`;
   - read the raw bytes, store them through the existing storage seam and write the batch SHA-256 before parsing;
   - parse/validate with the V3 rules and formats;
   - create the batch + rows in one transaction after validation;
   - move success to processed and failure to error with the V3-style names;
   - record a `job_run` (`merimen.ingest`) with counts and a readable error.
3. **Review and approval**:
   - extend the admin review dialog with the V3 fields: branch, handler, state, place of loss, department,
     classification;
   - approval creates the casefile server-side using the existing casefile create service, maps the Merimen payload,
     links the row to the new casefile and marks it `APPROVED` (keep the row; do not delete it like V3);
   - rejection keeps the row and reason;
   - add the reviewer permissions decision below.
4. **Parity choices**:
   - add the SRS idempotency key (`merimen_case_id + claim_no + claim_action`) so a re-sent file updates/skips rather
     than creating duplicate staged rows; report the skipped/updated count;
   - keep the raw CSV archive, which V3 did not have;
   - match an existing casefile by claim number before approval and let the reviewer reject/delete the redundant row;
   - do not implement the full Merimen SRS (image transfer, extra statuses, full retry/DLQ design) before UAT.

## 4. Duplicate handling and the email overlap

Merimen still emails assignments, and some firms create the casefile from the email before the SFTP file is reviewed.
The integration must make the duplicate obvious instead of silently creating a second casefile.

- On ingest, match each row to an existing casefile by trimmed `claim_no` first, then by vehicle registration as a
  warning. If exactly one casefile matches, store the match on the row and show **Casefile already exists** in the
  review queue.
- Approval of a matched row **links** the existing casefile and does not create a new one. This is already the current
  V4 approval behaviour; keep it and make the review screen say so explicitly.
- Add bulk selection and **Reject selected** / **Delete selected** for redundant pending rows, with a reason and an
  audit event. “Delete” removes the staged row; “Reject” keeps it with a reason. The reviewer should be able to select
  all filtered rows, not only the current page.
- Do not delete the raw batch file when rows are dismissed; the batch/audit record remains until the housekeeping
  retention window.
- Add a `DUPLICATE` or equivalent match state so the summary can show “already exists” separately from “new”. Do not
  auto-approve or auto-delete a matched row; the reviewer decides.

## 5. Housekeeping and retention

Yes, an unbounded integration will become a burden. V3 never cleans `processed/cases`, `error/cases` or `temp`; V4
must not repeat that.

Add a small **Admin → Integrations → Housekeeping** panel (not a separate top-level module) and a worker job:

- Disk usage for `incoming`, `temp`, `processed`, `error` and the raw archive, with file counts and oldest file age.
- Retention settings, default conservative and configurable:
  - processed CSVs: 90 days;
  - error CSVs: 180 days;
  - raw archived CSVs: 365 days;
  - terminal integration rows and their JSON payloads: 365 days; keep batch counts/audit metadata longer if needed.
- A dry-run and a manual “Run housekeeping” action for super administrators, plus a scheduled job.
- The job never deletes pending rows, unprocessed incoming files, or audit records. It deletes only expired processed/
  error files and expired terminal rows/batches under the configured policy, and records a `job_run` with counts.
- A disk-usage warning when the CSV volume or raw archive crosses a threshold; alert through the existing notification/
  job monitoring path.
- Because each CSV can contain 100+ rows, store the raw file once (content-addressed) and avoid keeping a second copy in
  the row payload beyond the retention window. Batch rows are the searchable history; raw files are the audit copy.

At the current volume this is small, but the retention settings make it predictable if Merimen moves to frequent,
large files.

## 6. Folder strategy — do not disturb V3

### UAT (recommended)

Use a **shadow folder**, not the live V3 path:

```
/var/www/application/csv_inbound_v4/
  incoming/cases/
  processed/cases/
  error/cases/
  temp/
```

- V4 points only at `csv_inbound_v4` during UAT.
- Merimen continues uploading to the unchanged V3 path.
- V3's scheduler continues to run exactly as today.
- UAT files are copied manually from a controlled sample set; no SFTP credential or Merimen contact is needed.
- This lets us prove parsing, moving, review, casefile creation and errors without any risk to live files.

Do **not** point V4 at `/var/www/application/csv_inbound` while V3's scheduler is running; both would compete for the
same files.

### Cutover

- Keep Merimen's existing path and credentials unchanged:
  `/var/www/application/csv_inbound/incoming/cases`.
- Stop the V3 Merimen scheduler first (PM2 stop/disable), then enable the V4 worker against the same path.
- Process one controlled file, verify batch/rows and move names, then hand over to Merimen's normal flow.
- V4 can use the same `processed/cases` and `error/cases` folders after V3 is stopped, or its own sibling folders if
  the owner wants a clean V4 history. Do not use a symlink or a bind mount for the UAT phase.

## 7. Permissions plan

V4 runs as the `aasb` user. Merimen uploads as `adjmeri` over SFTP. Neither should be root.

The current V3 `incoming/cases` directory is `drwxrwsr-x adjmeri:sftp_users` (setgid). Keep that ownership/path; do
not change it just to make V4 work.

Recommended:

- Add `aasb` to the existing `sftp_users` group, or use a POSIX ACL if group membership is too broad:
  - `setfacl -m u:aasb:rwx` on `incoming/cases`, `temp`, `processed/cases` and `error/cases`;
  - default ACLs so uploaded files are readable by `aasb`;
  - keep `adjmeri` as owner and `sftp_users` as group.
- Grant `adjmeri` write only to `incoming/cases` and `incoming/images`; do not give the SFTP user write access to
  `processed` or `error`.
- Grant `aasb` read/write/rename on `incoming`, `processed`, `error` and `temp` (the V3 scheduler uses `temp`).
- Verify with `sudo -u aasb test -r/-w` and a controlled `mv` on a copy, not by changing live files.
- Reviewer permissions (confirmed 2026-12-01): grant `integration.view` and `integration.approve` to `admin`,
  `super_admin`, `manager` and `clerk`. Do **not** grant them to branch manager or branch clerk. Keep the permission
  checks, not role-name checks.
- The review queue is a top-level **`/integrations`** workspace page and navigation item, not part of the Admin area.
  `integration.view`/`integration.approve` do not open `/admin`; a manager or clerk sees Integrations and no Admin link.
  The API keeps the `/admin/integration/*` paths behind a path-specific guard, so only the queue is reachable without
  the admin-area permissions.
- Do not rotate or move the Merimen credentials until the owner confirms the cutover window. The V3 config hardcodes a
  password and legacy KEX; V4 should read a secret/env value and try modern KEX first.

## 8. Testing without disturbing V3

1. **Unit tests** — parser fixtures for valid/invalid dates and times, missing Merimen ID, duplicate names, partial
   insert failure, error-file naming, unique processed names.
2. **Local integration** — temp folder on the dev machine; run the one-shot ingest, assert batch/row counts and file
   moves. No SFTP.
3. **UAT shadow** — copy sample CSVs into `csv_inbound_v4/incoming/cases`; run the worker; approve one row and verify
   the created casefile; force one bad CSV and verify it lands in `error/cases`.
4. **SFTP smoke** — only after the owner provides a UAT host/credential and approves the connection. Do not connect to
   the shared V3 host from this workspace. Prefer a read-only test account or a copy of the incoming folder.
5. **Cutover rehearsal** — owner-driven, manual; stop V3 scheduler, enable V4, one file, rollback if needed.

## 9. Implementation phases

1. **Local ingest foundation** — config, CSV parser, idempotency key, batch/row creation, file mover, unit tests,
   one-shot command.
2. **Worker job** — hourly schedule, no-overlap guard, timeout, `job_run`, error handling.
3. **Review/approval** — V3 review fields, duplicate matching, bulk reject/delete, server-side casefile creation,
   permissions, audit.
4. **Housekeeping** — retention settings, disk usage, dry-run and scheduled cleanup.
5. **UAT shadow run** — docs/runbook, sample files, folder/permission setup; owner executes on the host.
6. **Cutover** — V3 scheduler off, V4 path switched, one controlled file, handover.

## 10. Open decisions

1. UAT shadow path and host: is `/var/www/application/csv_inbound_v4` acceptable? V4 runs as `aasb`, with `paandian`
   as the administrative operator.
2. Retention defaults: confirm 90/180/365 days for processed/error/raw and 365 days for terminal rows, or set different
   values before the first housekeeping run.
3. Duplicate policy: confirmed — add the SRS idempotency key. Preserve the reviewer’s ability to reject/delete a row
   that matches an existing email-created casefile; do not auto-create a duplicate.
4. SFTP security: use modern KEX first. This is a client-side negotiation change and does **not** require Merimen to
   change the upload folder or credentials. If Merimen’s server refuses modern KEX, record the exception and coordinate
   the upgrade/credential rotation with Merimen; do not silently keep the legacy algorithms.
