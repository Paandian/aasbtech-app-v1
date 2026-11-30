# Merimen V4 parity plan â€” 2026-11-30

**Status:** plan only; no live SFTP or V3 host has been touched.

The goal is to make V4 behave like V3 for the existing Merimen feed before UAT, not to implement the full Merimen SRS.
V3 remains the production source of truth until the owner performs the manual UAT/cutover run.

## 1. V3 behaviour â€” verified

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
  create a casefile and it has no review-field editor.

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
   - preserve V3's duplicate-row behaviour for the first UAT pass (the existing per-batch uniqueness is enough);
   - keep the raw CSV archive, which V3 did not have;
   - do not implement the full Merimen SRS (image transfer, extra statuses, full retry/DLQ design) before UAT.

## 4. Folder strategy â€” do not disturb V3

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

## 5. Permissions plan

V4 runs as the `aasb` user. Merimen uploads as `adjmeri` over SFTP. Neither should be root.

Recommended:

- Create a shared group `merimen-ingest` and add `aasb` and `adjmeri`.
- Keep the chroot root `/var/www/application/csv_inbound` owned by `root:merimen-ingest`, mode `2775` on the writable
  directories so new files inherit the group.
- Grant `adjmeri` write only to `incoming/cases`; do not give the SFTP user write access to `processed` or `error`.
- Grant `aasb` read/write/rename on `incoming`, `processed`, `error` and `temp`.
- Prefer POSIX ACLs if the SFTP chroot already has restrictive ownership:
  - `setfacl -m u:aasb:rwx` on all four directories;
  - `setfacl -m u:adjmeri:rwx` on `incoming/cases` only;
  - default ACLs on `incoming/cases` so uploaded files are group-readable.
- Verify with `sudo -u aasb test -r/-w` and a controlled `mv`, not by changing live files.
- Do not rotate or move the Merimen credentials until the owner has confirmed the cutover window.

## 6. Testing without disturbing V3

1. **Unit tests** â€” parser fixtures for valid/invalid dates and times, missing Merimen ID, duplicate names, partial
   insert failure, error-file naming, unique processed names.
2. **Local integration** â€” temp folder on the dev machine; run the one-shot ingest, assert batch/row counts and file
   moves. No SFTP.
3. **UAT shadow** â€” copy sample CSVs into `csv_inbound_v4/incoming/cases`; run the worker; approve one row and verify
   the created casefile; force one bad CSV and verify it lands in `error/cases`.
4. **SFTP smoke** â€” only after the owner provides a UAT host/credential and approves the connection. Do not connect to
   the shared V3 host from this workspace. Prefer a read-only test account or a copy of the incoming folder.
5. **Cutover rehearsal** â€” owner-driven, manual; stop V3 scheduler, enable V4, one file, rollback if needed.

## 7. Implementation phases

1. **Local ingest foundation** â€” config, CSV parser, batch/row creation, file mover, unit tests, one-shot command.
2. **Worker job** â€” hourly schedule, no-overlap guard, timeout, `job_run`, error handling.
3. **Review/approval** â€” V3 review fields, server-side casefile creation, permissions, audit.
4. **UAT shadow run** â€” docs/runbook, sample files, folder/permission setup; owner executes on the host.
5. **Cutover** â€” V3 scheduler off, V4 path switched, one controlled file, handover.

## 8. Open decisions

1. UAT shadow path and host: is `/var/www/application/csv_inbound_v4` acceptable, and which user runs V4?
2. Reviewer permissions: V3 allowed admin/manager/branch manager/clerk/branch clerk. V4 currently keeps
   `integration.view/approve` to admin/super only. For parity, grant the V3 reviewer roles, or keep UAT admin-only?
3. Duplicate handling: preserve V3's duplicate staged rows for the first pass, or add the SRS idempotency key now?
4. SFTP security: the V3 config hardcodes a password and old KEX algorithms. V4 should use env/secret storage and
   modern KEX. If Merimen's server requires the old KEX, record the exception and rotate the credential.
