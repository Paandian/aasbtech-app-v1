# SRS 03.11 — Monthly claims (V4)

**Status:** agreed with the owner on 2026-11-28.
**Supersedes:** `aasbtech-v3/srs/03-functional-spec/11-claims-v3.md` wherever the two differ.
**Reference material:** V3 source (`aasbtech-v3/do-backend-v3`, `aasbtech-v3/do-client-v3`), and the local reference
files `docs-files/claims/sample-claims-report-2026-10.pdf` and `docs-files/claims/sample-claim-form.xlsx` (gitignored
because they contain claim data).

The V3 documentation describes an implementation with two claim controllers, a status-based dashboard and a scheduler
that does not match the client's process. This document is the V4 source of truth. If code, V3 or an older SRS disagrees,
this document wins.

## Agreed decisions (2026-11-28)

1. A claim group is keyed by **invoice month**; the report header uses that month. October invoices are processed in
   November.
2. The module has **Active claims** (last month's invoices, in review) and **Current month** (this month's invoices, a
   forecast). The forecast is editable and becomes the next active claim on day 1.
3. The calendar is **1/6/9/13**, configurable by a super admin.
4. **Section A is editable by the adjuster until the day-6 lock**, then locked for everyone. Manager and payroll clerk
   may edit **Sections B and C only**.
5. **Double claiming is allowed**: an old missed casefile or a second adjuster's additional work goes to Section B with a
   link to the original.
6. Section B uses the full Section A layout. Entering a **casefile id** fills every field except the eight amount
   columns; the adjuster fills those manually.
7. Section C holds miscellaneous/dynamic lines and the fixed extras (accommodation, handphone, parking, specified,
   less travel advance), plus claim documents/receipts.
8. The global minimum is **RM 20,000 of Section A only**, editable in admin claim settings. It is a warning; payroll
   makes the final approve/PENDING decision. Section B/C count toward the amount payable but not the minimum.
9. **PENDING is manual and has its own tab.** A PENDING group stays in the life-cycle and the adjuster can move all or
   selected **Section A/B** lines into the next active claim. Section C is ignored on transfer and must be re-entered in
   the active claim. When the last line leaves, the PENDING group becomes `TRANSFERRED`. There is no automatic
   carry-forward.
10. **Full payment only.** Payment happens outside the app; the payroll manager records the amount and optional proof.
11. The output is a **PDF claim report** (download/print), not .xlsx, matching the sample. It is available at every
    status with a status stamp and the three approval levels.
12. Correction messages are **in-app and email**, tied to a Section B line, and are **not printed** in the report.
13. **REJECTED is terminal** and is not carried forward. **PENDING persists.**
14. Claims bookkeeping is a paid/PENDING register with receipts, totals and PDF/CSV export; no GL, bank reconciliation or
    payment batches in this version.
15. Database changes are **additive and claims-only**; the casefile/V3 migration is not restructured.

---

## 1. Purpose and scope

The claims module turns completed casefile work into one monthly reimbursement claim per adjuster, routed through
manager and payroll review, then paid.

In scope:

- Passive claim details captured at Complete Investigation.
- One claim group per adjuster per **invoice month**.
- Active claim and current-month forecast lists.
- Sections A, B and C, including claim documents and payment proof.
- The 1/6/9/13 review calendar (configurable).
- Manager/payroll correction loop with targeted messages.
- PENDING carry-forward and line-level accumulation.
- Global minimum-claim warning (default RM 20,000).
- The exact PDF claim report, printable at any status.
- Claims bookkeeping.

Out of scope for this version:

- Executing the payment, bank reconciliation, payment batches or GL codes.
- Profile images.
- General notification centre beyond the header bell and claim/casefile messages (the TAT digest is behind an off-by-default switch).

---

## 2. Terms and the month contract

| Term                 | Meaning                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Invoice month**    | The month in which the casefile was invoiced (`invoiced_at`). The report and the group key use this month.                         |
| **Processing month** | The month after the invoice month, when the claim is active. October invoices are processed in November.                           |
| **Current month**    | The invoice month that is still accruing. It is a forecast for the next processing month.                                          |
| **Active claim**     | The claim group for last month's invoices, currently in the 1–6/6–9/9–13 window.                                                   |
| **PENDING**          | A claim that payroll did not approve for payment. It stays in the life-cycle and its lines may be moved into a later active claim. |

**Decision:** the group is keyed by `(adjuster_id, invoice_month)`, matching V3 and the report header (`MONTH: 2026-10`).
The processing month is derived, not stored as the key. The UI may show “October 2026 · processed in November” but the
report and all exports use the invoice month.

**V3 confirmation (2026-11-28):** `srs/03-functional-spec/11-claims-v3.md` defines Section A as casefiles with
`dateFinal` in the target month and status `INFI`/`DISP`/`PDISP`/`CLO`, and says the claim month is the invoice month
(`dateFinal`). `invoising.vue` sets `dateFinal` when the invoice is issued; `dateClosed` only archives the file.
`04-casefile-lifecycle.md` notes that a transfer after invoicing keeps `dateFinal`, so the claim stays in its original
invoice month. **Invoice date wins; close date is irrelevant to the claim month.**

### Worked example

- A casefile invoiced on 15 October 2026 belongs to invoice month **2026-10**.
- During October it appears in the adjuster's **Current month** forecast.
- On **1 November 2026** it becomes the **Active claim** for invoice month 2026-10.
- The adjuster edits it until **6 November**. The report is titled **2026-10**, not 2026-11.
- Casefiles invoiced in November 2026 appear in the Current month list during November and become active on
  1 December 2026.

### Trigger

- Completing investigation writes the claim components to `casefile_claim`, but this is **passive**; it is not yet a
  monthly claim.
- A casefile becomes claimable when it is invoiced. If it is closed without an invoice, the closed month is used, the
  invoice number/amount may be zero or blank, and the adjuster can still claim the eight work components. There is no
  original claim reference in that case. If both dates exist, the invoice month wins.
- The last day of the month is the cut-off, at midnight Kuala Lumpur. The month-end set is finalised by the day-1 job.

---

## 3. Actors and permissions

| Role                         | Scope and rights                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Adjuster**                 | Own groups only. Edits Sections A, B and C in the current-month forecast and in the active DRAFT until the day-6 lock. Uploads claim documents. Moves PENDING lines into the active claim. Downloads/prints own report.         |
| **Manager / Branch Manager** | Groups in scope. Reviews, approves, queries, rejects, unlocks the adjuster, adds/edits Sections B and C, sends messages. Cannot edit Section A after the lock. Downloads/prints. Branch managers are limited to their branches. |
| **Payroll Clerk**            | All groups (or the configured payroll scope). Reviews, approves, queries, rejects, requests correction, adds/edits Sections B and C. Cannot edit Section A after the lock. Downloads/prints.                                    |
| **Payroll Manager**          | Final approval and payment recording. Can approve or set PENDING. Does not edit claim amounts (payment only, plus optional proof). Downloads/prints.                                                                            |
| **Admin / Super Admin**      | `claim.admin.override` for forced transitions with a reason; claim settings.                                                                                                                                                    |
| **Other roles**              | No claim access unless a claim permission is granted. The full report is limited to a user with claim read access; an adjuster only sees their own.                                                                             |

Permissions:

- `claim.read.own`, `claim.read.all`
- `claim.submit`
- `claim.review.manager`
- `claim.review.payroll_clerk`
- `claim.review.payroll_manager`
- `claim.pay`
- `claim.admin.override`

Role names are never compared in code; permissions are. A branch manager with `claim.read.all` is still limited to the
branches in their profile.

---

## 4. States and transitions

### 4.1 Status vocabulary

`PRE-DRAFT`, `DRAFT`, `MANAGER_REVIEW`, `MANAGER_APPROVED`, `QUERIED`, `REJECTED`, `PAYROLL_CLERK_REVIEW`,
`PAYROLL_CLERK_APPROVED`, `PAYROLL_MANAGER_REVIEW`, `PAID`, `PENDING`, `TRANSFERRED`.

`TRANSFERRED` is the terminal state of a PENDING group whose last A/B line has moved to a later active claim. The empty
group stays in the audit trail but is hidden from the PENDING tab.

`QUERIED` is retained for migrated V3 data. New corrections use **DRAFT reopened** (see §5.4) to match the owner's
wording; the report still has a QUERIED stamp for migrated rows.

`REJECTED` is terminal. `PENDING` remains in the life-cycle. `PAID` is terminal.

### 4.2 The calendar

The day numbers and times are **super-admin settings** under claim settings. Defaults:

| Job             | Default       | Action                                                                                         |
| --------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| Activate        | day 1, 00:01  | PRE-DRAFT for the previous invoice month → DRAFT active claim; set stage deadlines             |
| Adjuster lock   | day 6, 00:01  | DRAFT → MANAGER_REVIEW, unless correction/hold                                                 |
| Manager forward | day 9, 00:01  | MANAGER_REVIEW / MANAGER_APPROVED → PAYROLL_CLERK_REVIEW, unless correction/hold               |
| Payroll forward | day 13, 00:01 | PAYROLL_CLERK_REVIEW / PAYROLL_CLERK_APPROVED → PAYROLL_MANAGER_REVIEW, unless correction/hold |

There is no automatic PENDING. Payroll decides PENDING when the claim is not payable or the minimum is not met.

The jobs operate on each group's **stage deadline**, not only on a global day. At activation the system stores the
deadline for the group; an unlock/resubmit can set a new deadline. A group whose deadline has passed is forwarded, so a
missed midnight run catches up on the next run.

**Implementation (2026-11-29).** `apps/api/src/claims/calendar.ts` runs from the worker every minute
(`claims.calendar`) and is also called as a tenant catch-up when `/claims` loads. It is conditional on `row_version`, so
a page load and the worker cannot both advance one group; skipped groups are counted. `job_run` is written only when a
run moved something. The lock and forward days come from `claims.adjuster_lock_day`, `claims.manager_forward_day` and
`claims.payroll_forward_day` (default 6/9/13).

### 4.3 Transition table

| From                                                             | To                     | Actor                             | Notes                                                      |
| ---------------------------------------------------------------- | ---------------------- | --------------------------------- | ---------------------------------------------------------- |
| PRE-DRAFT                                                        | DRAFT                  | system (day 1)                    | Finalise the invoice set; set deadlines; adjuster may edit |
| DRAFT                                                            | MANAGER_REVIEW         | system (day 6) or adjuster submit | Owner may submit early                                     |
| MANAGER_REVIEW                                                   | MANAGER_APPROVED       | manager                           | Verify and approve                                         |
| MANAGER_REVIEW                                                   | DRAFT                  | manager                           | Unlock with reason/message; correction open                |
| MANAGER_REVIEW                                                   | PAYROLL_CLERK_REVIEW   | system (day 9)                    | Auto-forward if untouched                                  |
| MANAGER_APPROVED                                                 | PAYROLL_CLERK_REVIEW   | payroll clerk / system            | Begin payroll review                                       |
| PAYROLL_CLERK_REVIEW                                             | PAYROLL_CLERK_APPROVED | payroll clerk                     | Verify and approve                                         |
| PAYROLL_CLERK_REVIEW                                             | DRAFT                  | payroll clerk                     | Request correction with reason/message                     |
| PAYROLL_CLERK_REVIEW / PAYROLL_CLERK_APPROVED                    | PAYROLL_MANAGER_REVIEW | payroll manager / system (day 13) | Forward to final approval                                  |
| PAYROLL_MANAGER_REVIEW                                           | PAID                   | payroll manager                   | Full payment only; record amount and optional proof        |
| PAYROLL_MANAGER_REVIEW / PAYROLL_CLERK_REVIEW / MANAGER_APPROVED | PENDING                | payroll clerk / payroll manager   | Minimum not met or payment deferred                        |
| DRAFT / MANAGER_REVIEW / PAYROLL_CLERK_REVIEW                    | REJECTED               | manager / payroll clerk           | Terminal, reason required; not carried forward             |
| PENDING                                                          | DRAFT                  | system / adjuster                 | Lines may be moved into the active claim                   |

Admin/super with `claim.admin.override` may force a transition with a recorded reason. The reason is mandatory and
audited.

### 4.4 Manager and payroll edits

- The **adjuster** may edit Sections A, B and C while the group is PRE-DRAFT, and in DRAFT until the day-6 lock.
- The **manager** may edit Sections B and C after the lock, and may add B/C lines on the adjuster's behalf.
- The **payroll clerk** may edit Sections B and C, and may add B/C lines.
- **Section A is locked** once the claim leaves the adjuster. Manager and payroll verify it against the invoice but do
  not change it.
- The **payroll manager** does not edit claim amounts; they approve, set PENDING, or record the full payment.

Any edit to a line records the previous value, the new value, the actor and the reason (where required).

---

## 5. Locks, correction and PENDING

### 5.1 The adjuster lock

Day 6 at 00:01 moves every due DRAFT group to MANAGER_REVIEW. The adjuster cannot edit it afterwards, except through an
explicit correction.

### 5.2 Per-claim hold

Auto-forward is **per claim**, never for all of an adjuster's claims. A group with `correction_open = true` or
`hold_until > now` is skipped by the forward jobs; every other group continues.

A manager may also place a manual hold while reviewing a claim, so the midnight job cannot move it mid-review.

**Implementation (2026-11-29).** The calendar honours `hold_until` and an open correction. A manager, payroll clerk or
payroll manager can place or release a hold from the claim detail:
`POST /claims/:id/hold` (endpoint `until`, `reason`) and `POST /claims/:id/hold/release`. A hold is allowed only while a
claim is under review, must be in the future and is capped at 90 days; both actions bump `row_version` and write
`CLAIM_HOLD_SET` / `CLAIM_HOLD_RELEASED`.

### 5.3 Unlock

- A manager or payroll clerk may reopen the DRAFT with a reason and a targeted message.
- The group returns to DRAFT, `correction_open = true`, `returned_from` records the stage, and a new `stage_due_at`
  is set (default one working day, configurable).
- The adjuster edits and resubmits. The group returns to `returned_from` with a new review deadline, so it is not
  instantly forwarded because the global day 9/13 has passed.
- All unlocks, reasons, messages and resubmissions are claim events.

The correction window is **one working day** by default and is configurable. Only the **manager and payroll clerk** may
unlock; the payroll manager does not. All unlocks, reasons, messages and resubmissions are claim events.

**Implementation (2026-11-29).** The transitions above are `rules.ts` entries (`MANAGER_REVIEW → DRAFT` and
`PAYROLL_CLERK_REVIEW → DRAFT`, both requiring a comment). The transition service sets `correction_open`,
`returned_from`, `return_reason`, `unlocked_by/at` and a `stage_due_at` of now plus `claims.correction_hours` (default
24). The adjuster's normal submit returns the group to `returned_from` with the same fresh window, and is audited as
`CLAIM_RESUBMITTED`; the unlock is `CLAIM_UNLOCKED`. The calendar skips an open correction, and when the window expires
it returns the draft to the stage that asked for it (`CLAIM_CORRECTION_EXPIRED`) with a fresh review window instead of
leaving it open forever. Section A is re-synced on resubmission.

A correction also creates a targeted message to the adjuster (`claim_message`) and queues a bell and email notification.
Reviewers can send further messages from the group to the adjuster, optionally tied to a Section B or C line
(`POST /claims/:id/messages`); the detail screen lists the thread and marks messages to the caller as read. The global
bell reads the same **BELL** rows through `GET /api/v1/notifications`, so claims do not need a second notification path.

### 5.4 PENDING and accumulation

- Payroll sets PENDING when the claim is below the minimum, or when payment is deferred.
- The PENDING group keeps its original invoice month and its lines. It is not merged automatically.
- PENDING has its **own tab**, separate from Active and Current.
- The adjuster sees the PENDING group with a **Move to active claim** action.
- The adjuster may move **all or selected Section A/B lines** into the current active DRAFT group. Moving is allowed
  during the active claim's adjuster-edit window (days 1-6).
- **Section C is not moved.** The PENDING Section C remains with the source group and is ignored; the adjuster re-enters
  the expenses in the active claim.
- A moved line keeps `moved_from_group_id`/`original_line_id`; the source line is marked moved and excluded from the
  PENDING total. The move is audited.
- Moved lines count toward the active claim's total. Only moved **Section A** lines count toward the RM 20,000 minimum;
  Section B and C do not.
- When the last A/B line is moved, the source PENDING group becomes **`TRANSFERRED`**. It stays in the audit trail but is
  hidden from the PENDING tab.

**Implementation (2026-11-29).** `POST /claims/:id/transfer-lines` accepts selected line ids and the source
`expected_version`. It resolves the adjuster's current active draft (or an explicit `target_group_id`), requires the
target to be a DRAFT inside the edit window (or a correction), copies the Section A/B lines with
`original_group_id`/`original_line_id`/`moved_from_group_id`, marks the source lines `moved_to_group_id`, and writes
`CLAIM_LINES_MOVED` on the source plus `CLAIM_LINES_RECEIVED` on the target. When no A/B lines remain the source becomes
`TRANSFERRED` and gets `CLAIM_TRANSFERRED`. The PENDING detail screen offers **Move to active claim** with a line picker;
moved lines are excluded from the source totals and included in the target's Section A total and minimum.

The active-target rule is the processing month: a PENDING claim can only move lines into the DRAFT whose
`processing_month` is the current Kuala Lumpur month, and only before its day-6 lock (or during its correction window).

REJECTED groups do not carry forward.

---

## 6. Minimum claim

- Global setting `claims.minimum_amount`, default **RM 20,000.00**, editable in **Admin → Claim settings**.
- It is compared with the **Section A total only**. Section B and Section C count toward the amount payable but not the
  minimum.
- It is a **warning**, not a hard block. The adjuster sees progress and a shortfall warning in the dashboard and detail.
- The payroll clerk/manager make the final decision: approve or PENDING.
- The warning must show the Section A total, the minimum, and the difference.

---

## 7. The claim group

A group is one adjuster's claim for one invoice month. Key: `(adjuster_id, invoice_month)`.

### 7.1 PRE-DRAFT (current-month forecast)

- The Current month list is the forecast for the invoice month still accruing.
- It is a real PRE-DRAFT group so the adjuster can edit all three sections and forecast the number of cases and amount.
- Manager and payroll see it **read-only**; only the owning adjuster edits it.
- Section A is synced from newly invoiced casefiles. A sync adds new lines; it does not overwrite a line the adjuster has
  edited. A cancelled/removed invoice is flagged for review rather than silently deleted.
- The current-month forecast is **materialised automatically** for every adjuster with a claimable invoice in the
  accruing month. The list request creates any missing PRE-DRAFT group and writes a SYSTEM `FORECAST_CREATED` event;
  the Current tab is therefore not empty merely because nobody clicked **New claim group**. The manual create remains
  for corrections or an adjuster with no invoice yet.
- The group's processing month is always the **month after its invoice month** (`M + 1`). It stays PRE-DRAFT for the
  whole of `M`, so the calendar cannot activate it early. If a current-month group is found in an active status (for
  example after an earlier bad activation), the list repairs it back to PRE-DRAFT for `M + 1` and writes a SYSTEM
  `FORECAST_REPAIRED` event before building the tabs.
- On day 1 of the next month the group becomes the Active DRAFT claim for that invoice month.

### 7.2 Active claim

- The Active list shows the previous invoice month's group while it is in the 1–6/6–9/9–13 window.
- The adjuster edits A/B/C until the day-6 lock.
- The group is then reviewed by manager, payroll clerk and payroll manager in that order.
- The report can be downloaded/printed at any status.

### 7.2.1 Tab month contract

The three visible tabs are invoice-month contracts, not status buckets:

| Tab     | Invoice month                   | Statuses                                                                                                |
| ------- | ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Active  | last month (`processing_month`) | DRAFT, MANAGER_REVIEW, MANAGER_APPROVED, PAYROLL_CLERK_REVIEW/APPROVED, PAYROLL_MANAGER_REVIEW, QUERIED |
| Current | this month (`invoice_month`)    | PRE-DRAFT                                                                                               |
| Pending | older than `processing_month`   | PENDING                                                                                                 |

A casefile's **close date does not move its claim month**. A file invoiced in October and closed in November stays in the
October active claim. A November-invoiced group never appears in Active. An explicit Month filter narrows the chosen
view; it never removes the month contract of the tab.

### 7.3 Group fields

- `invoice_month` (`YYYY-MM`), `processing_month` (derived), `adjuster_id`, `branch_id`.
- `status`, `row_version`.
- `activated_at`, `submitted_at`, `stage_due_at`, `correction_open`, `returned_from`, `return_reason`,
  `hold_until`, `unlocked_by`, `unlocked_at`.
- `paid_at`, `paid_amount`.
- `legacy_approval` for migrated V3 approver metadata.

---

## 8. Sections

### 8.1 Section A — initial claims

- Source: casefiles invoiced in the invoice month for the adjuster, in a claimable phase (invoiced, dispatched,
  partially dispatched, closed), using the latest `casefile_claim`.
- One line per casefile. Columns: type, file no., vehicle no., insurer, invoice no., invoice amount, adjusting fees,
  place of loss, travelling/mileage, additional, SD & stamps, medical report, police doc., JPJ doc., misc, typing,
  total.
- The eight amount components are copied from the investigation claim at sync time. The adjuster may correct them
  before the day-6 lock; the edit is stored on the claim line, not written back to `casefile_claim`.
- The invoice amount and adjusting fees are reference columns, not part of the claim total.
- After the lock, Section A is read-only for everyone.
- The manager/payroll verifies the claim against the invoice. A claim may be higher or lower than the invoice amount;
  the report and UI show both so the reviewer can judge profitability.

### 8.2 Section B — follow-up / shared files

- Same 18-column layout as Section A.
- The adjuster enters a **casefile id** in Ref. The lookup fills every available field **except the eight amount
  columns**; the adjuster fills those for the additional work.
- Used for a casefile missed in an earlier month, or additional work on another adjuster's casefile (second adjuster).
- A casefile may therefore appear in more than one open/paid claim. The link to the original casefile/group/line is
  kept, and the UI warns that it is a shared/additional claim. A reason/comment is recorded.
- The row keeps a snapshot of the looked-up fields plus the casefile link, so a later casefile edit does not silently
  change a submitted claim.
- Section B is editable by the adjuster before the lock and by the manager/payroll clerk afterwards.

### 8.3 Section C — miscellaneous claims

Section C contains:

- **Permanent rows**, always present in the editor and the report:
  - Accommodation: nightly rate × days = total (the overall amount is computed, not typed).
  - Handphone bill.
  - Monthly parking fees.
  - Less travelling advance (entered positive, stored negative).
- **Please specify** rows on demand. The row's drop-list is:
  `Accommodation`, `Car rental`, `Cleaner services`, `Courier service`, `Flight ticket`, `Internet bill`,
  `Marketing expense`, `Monthly parking fees`, `Stationeries`, `Toll`, `Up keep computer`, `Up keep office`, `Misc`.
  Selecting an item keeps that row labelled and appends a fresh `PLEASE SPECIFY` row for the next item.
- On-demand dynamic rows remain supported for migrated data and are shown under `PLEASE SPECIFY` when no category is
  recorded.
- Formula:
  `amount payable = Section A total + Section B total + accommodation + handphone + parking + specified − travelling advance`.
- Section C documents and receipts are uploaded here.
- Section C is editable by the adjuster before the lock and by the manager/payroll clerk afterwards.

**Implementation (2026-11-29).** The editor always sends the four permanent rows, even when zero, and the API
recomputes accommodation as `rate × days` and stores the travel advance negative. The report renders the permanent rows
with their rate/day detail and the amount payable block. The full editor still uses `PUT /claims/:id/section-c/full`.

### 8.4 Totals

- Each line total = the sum of the eight amount columns.
- Section A total, Section B total and grand total A+B are shown.
- Section C subtotal = grand total A+B, then the fixed additions/deductions produce the amount payable.
- Money is stored as `DECIMAL(12,2)` and rendered as `#,##0.00`.

---

## 9. Documents

- Claim documents are a separate document family from casefile documents, Merimen files and profile images.
- They belong to a claim group and optionally to a Section B/C line or a Section C category.
- The adjuster uploads proofs/receipts while editing; manager/payroll may add payment proof.
- The existing storage abstraction is reused (local stream in development, `X-Accel-Redirect` in production).
- The upload validates size and MIME type, stores a content hash, and writes an audit event.
- Suggested categories: claim proof/receipt, supporting document, payment proof.
- Payment proof is optional.
- Download follows the claim scope: adjuster own; manager/payroll in scope; no public link.
- Documents are not printed in the claim report; the report is the financial form.

**Implementation (2026-11-29).** `POST /claims/:id/attachments` takes a multipart file plus `kind` (`CLAIM_DOC` or
`PAYMENT_PROOF`), an optional `category` and an optional `line_id`. The owning adjuster uploads claim documents while
the group is PRE-DRAFT/DRAFT; management and payroll may add payment proof. The route reuses the shared storage seam
with the key `claims/{groupId}/{sha256}`, the casefile extension/MIME allowlist and the 25 MB ceiling. Metadata is stored
in `monthly_claim_attachment`; `GET /claims/:id` lists active attachments and
`GET /claims/:id/attachments/:attachmentId/download` streams or redirects through the same storage. `DELETE` soft-deletes
and writes `CLAIM_ATTACHMENT_DELETED`; upload writes `CLAIM_ATTACHMENT_UPLOADED`. The claim detail has a Documents card
with download, remove and an upload form; documents remain outside the printed claim report.

---

## 10. Messages and notifications

- A manager or payroll clerk can send a targeted message to the adjuster, tied to the group and optionally to a
  Section B line/casefile.
- The message is delivered in-app and by email through the existing outbox/worker.
- It is **not** printed in the claim report.
- The adjuster sees the message in the claim and in the notification area; read state is recorded.
- Messages are claim events/audit records.
- REJECTED is terminal and is not carried into the next month, even if a message exists.
- PENDING remains in the life-cycle; the adjuster can correct and move lines forward.

---

## 11. Report / PDF

The report is the exact claim form in the sample: A4 landscape, one page per section when it fits, multiple pages with
repeated headers when a section is long.

### 11.1 Header

- Tenant legal name (dynamic, from the tenant profile; the sample shows “ASSOCIATED ADJUSTERS SDN BHD”).
- “MONTHLY REIMBURSEMENT CLAIMS”.
- Adjuster name.
- Invoice month `YYYY-MM`.
- Status stamp, top right.

### 11.2 Status stamps

| Status                 | Stamp                  |
| ---------------------- | ---------------------- |
| PRE-DRAFT / DRAFT      | DRAFT                  |
| MANAGER_REVIEW         | MANAGER REVIEW         |
| MANAGER_APPROVED       | MANAGER APPROVED       |
| PAYROLL_CLERK_REVIEW   | CLERK REVIEW           |
| PAYROLL_CLERK_APPROVED | CLERK APPROVED         |
| PAYROLL_MANAGER_REVIEW | PAYROLL MANAGER REVIEW |
| PAID                   | PAID                   |
| QUERIED                | QUERIED                |
| REJECTED               | REJECTED               |
| PENDING                | PENDING                |
| TRANSFERRED            | No report              |

The stamp wording is confirmed. The sample shows **CLERK APPROVED** in peach; each status uses its label from the table
in the same stamp position and tone.

### 11.3 Body

- **Section A — INITIAL CLAIMS**: the V3 18 columns — **NO., TYPE, FILE NO., VEHICLE NO., INSURER, INV NO., INV AMT,
  ADJ FEES, PLACE OF LOSS, TRAVEL, ADD., SD & STAMPS, MEDICAL, POLICE, JPJ, MISC, TYPING, TOTAL** — one numbered row per
  casefile, ordered by **INV NO.**, with a `SUB-TOTAL (Section A)` row and `TOTAL CLAIMS: N`.
- **Section B — FOLLOW UP / SHARED FILES**: the same columns and numbering, “No follow up claims” when empty, its own
  subtotal when present, and a `GRAND TOTAL (A + B)` row with per-column sums.
- **Section C — DYNAMIC CLAIMS**: one right-aligned **Description / Amount (RM)** table. It carries the accommodation
  line with its nightly rate and days, handphone bill, monthly parking fees, each selected please-specify item by its
  name (no generic “PLEASE SPECIFY”), less travel advance, and **AMOUNT PAYABLE**. There is no second Section C table.
- **APPROVED BY**: Level 1 Manager, Level 2 Payroll Clerk, Level 3 Payroll Manager, with names and dates filled from
  the approval events; blank if not reached.
- Messages and payment proof are not included. Vehicle numbers are printed in capitals.

### 11.4 Pagination and print

- A4 landscape, fit to width, print area A1:R{last row}; rows 1–6 repeat on every page (the workbook's print titles).
- When a section overflows, start a new page and repeat its header; keep the Section A/B/C titles and totals clear.
- The PDF is generated server-side and is also the print source; download and print are the same document.
- File name: `Claims_Report_YYYY-MM_<Adjuster Name>.pdf`.
- Available at every status; the stamp shows the current state. Adjusters see only their own; manager/payroll see all in
  scope.

**Implementation (2026-11-29).** `GET /claims/:id/report.pdf` builds the report with `pdfkit` in
`apps/api/src/claims/report.ts` and returns the bytes with the V3 file name. The page is A4 landscape with the tenant
name, adjuster/month/branch, status stamp, the V3 numbered columns and Section A/B rows ordered by invoice number,
per-column subtotals, Section C permanent/please-specify rows and the payable block, and the three approval levels from
claim events. Section A/B/C rows paginate with repeated headers; the payable block is kept together; every page carries a
`Page X of Y` footer. `TRANSFERRED` has no report. Claims documents, messages and payment proof are not printed.

### 11.5 Reference layout

The manual workbook `docs-files/claims/sample-claim-form.xlsx` is the field/formula reference (sheet `Claims Ver 3.3`):
18 columns A–R, 22 Section A rows (7–28), 6 Section B rows (29–34), TOTAL row 35, Section C rows 37–45, print titles
rows 1–6, freeze at A7, A4 landscape. The DATA sheet holds lookup lists for names, months, years, types, insurers,
accommodation rates, handphone values and specify options.

---

## 12. Bookkeeping

A separate bookkeeping view under claims, for payroll/admin:

- Register of claim groups by invoice month range, adjuster, branch and status.
- Columns: invoice month, adjuster, branch, status, claim total, amount payable, paid amount, receipt number,
  paid date, payment proof indicator.
- Views: paid, pending/outstanding, all.
- Totals: claim total, paid total, outstanding total.
- Receipts and cancellations (full payment only; cancellation keeps the audit).
- Filters and search; PDF/CSV export; print.
- No payment batches, bank reconciliation or GL codes in this version.
- Access: payroll and admin; managers read-only; the owning adjuster may view **their own** report read-only; no adjuster
  sees another adjuster's bookkeeping.

**Implementation (2026-11-29).** `GET /claims/bookkeeping` returns the scoped register and totals. Views are `all`
(PAID + PENDING), `paid` and `outstanding`; filters are invoice month from/to, adjuster, branch and a search over
adjuster/branch/receipt number. Columns are invoice month, adjuster, branch, status, claim total, amount payable, paid
amount, latest active receipt number, paid date and payment-proof indicator. `GET /claims/bookkeeping.csv` and
`GET /claims/bookkeeping.pdf` export the same filtered rows with totals. The `/claims/bookkeeping` screen is read-only
and linked from the claims dashboard.

---

## 13. Scheduler and operations

- Super-admin settings:
  - **Adjuster lock day** (default 6).
  - **Manager review days** (default 3).
  - **Payroll review days** (default 4).
  - **Minimum claim amount** (Section A only, default RM 20,000).
  - **Correction window** (default 24 hours).
  - **Allow missing claim group creation** (default off; shows the admin-only repair action).
  - Notifications enabled (default on; when off, claim, casefile-assignment and correction notifications are not queued).
  - **TAT midnight notification** (default off; `jobs.tat_alerts.enabled`) and **Merimen integration scheduler**
    (default off; `jobs.merimen.enabled`). Both are in Admin → System → Settings → Scheduled jobs.
    The manager-forward day is **derived** as adjuster lock day + manager review days (6 + 3 = 9). The payroll-forward
    day is manager-forward + payroll review days (9 + 4 = 13). There is no separate forward-day input, so changing a
    review duration moves the later deadline automatically.
- The admin-only **Create missing group** action exists only as an exception for a missed automatic forecast. Normal
  groups are generated by `ensureCurrentMonthForecasts` and the day-1 calendar.
- Retention: keep the current month, the active month and the prior three months (for example July-November 2026).
  A super-admin may purge groups before a chosen cutoff with a typed `DELETE` confirmation. The purge hard-deletes the
  groups and cascades their lines, events, notes, receipts, messages and attachment rows, and writes an audit event.
  Document bytes in storage are not removed by the database purge.
- Jobs run from the worker, write `job_run` history and are idempotent.
- Each group has `stage_due_at`; a job forwards only groups whose deadline has passed and that are not held/correcting.
- Historical migrated V3 groups with no V4 deadline are skipped; only the current processing month, or a group explicitly
  activated/resumed in V4, participates in the calendar. This prevents a 2023-2025 row from auto-forwarding because its
  old day-13 date is in the past.
- On boot, missed work is caught up by processing due groups; a partially completed job may be retried safely.
- A failure is logged with the group id and reason; the next run retries.
- Auto-forward is per claim. A correction/hold pauses only that group.
- There is no automatic carry-forward/PENDING; payroll makes that decision.
- Development should not send real email; the existing log transport is used.

---

## 14. Data model changes

All changes are additive and confined to claims; the casefile/V3 migration tables are untouched.

### 14.1 `monthly_claim_group`

Add:

- `processing_month` (`CHAR(7)`, derived from invoice month, indexed).
- `stage_due_at`, `hold_until`, `correction_open`, `returned_from`, `return_reason`.
- `unlocked_by`, `unlocked_at`.
- Optional `minimum_amount_snapshot` for the warning shown at the time.

Keep `month` as the invoice month (V3 compatibility and report header).

### 14.2 `monthly_claim_line`

Add the eight component columns (`trav_mileage`, `additional`, `sd_stamps`, `medical_report`, `police_doc`, `jpj_doc`,
`misc`, `typing`), the reference fields (`claim_type`, `file_no`, `vehicle_no`, `insurer_name`), and the lineage fields
(`original_group_id`, `original_line_id`, `moved_from_group_id`, `moved_to_group_id`, `moved_at`, `edit_reason`,
`edited_by`, `edited_at`). Keep `amount` as the computed total.

### 14.3 New tables

- `claim_message`: group, from/to user, section/line id, body, created_at, read_at, email status.
- Extend `monthly_claim_attachment` with `kind` (CLAIM_DOC/PAYMENT_PROOF), `category`/`row_type`, `deleted_at`.

### 14.4 Migration and backfill

- The V3 ETL already loads groups, Section A/B/C lines, notes and receipts.
- Extend the ETL to fill the new component/reference columns for Section A and B, and to map Section C categories.
- For V3 DRAFT groups with no Section A lines (V3 derived them live), run a claims-only backfill after the main ETL
  to materialise Section A from `casefile_claim`/casefiles. This does not change casefile migration or counts.
- Preserve `legacy_approval`.

---

## 15. API and screens

### 15.1 Planned API

- `GET /claims?view=active|current` — two lists, counts, minimum progress.
- `GET /claims/:id` — group, sections, totals, messages, receipts, events, stage deadlines.
- `POST /claims/:id/transitions` — submit, approve, query, reject, unlock, reopen, pending, paid.
- `POST /claims/:id/activate` — PRE-DRAFT → DRAFT (system/admin) and Section A sync.
- `PUT /claims/:id/section-a` — adjuster only before lock.
- `PUT /claims/:id/section-b/full` and `/section-c/full` — full lookup/category editors; the legacy simplified
  endpoints remain during the UI transition.
- `POST /claims/:id/lines/move` — move PENDING lines to the active group.
- `POST /claims/:id/messages`, `GET /claims/:id/messages`.
- `POST /claims/:id/attachments`, `GET /claims/:id/attachments/:attachmentId/download`.
- `GET /claims/:id/report.pdf` — the exact report.
- `GET /claims/bookkeeping` — register.
- `GET/PUT /admin/claims/settings` — minimum, job days, correction window.
- Existing receipt endpoints remain.

### 15.2 Screens

- **Claims dashboard** with **Active claims** and **Current month** tabs, minimum progress, status cards, filters.
- **Claim detail** with stage-aware action bar, Section A/B/C, totals, documents, messages, activity. Section A/B tables use
  the same 18 V3 columns and invoice-number order as the report, with a subtotal row.
- **PENDING group** with line selection and “Move to active claim”.
- **Bookkeeping** register.
- **Admin claim settings** for the minimum and scheduler.
- **Report preview/print** matching the sample PDF.

### 15.3 Access

- Adjuster: own only.
- Manager/branch manager: branch scope.
- Payroll clerk/manager: all (or configured payroll scope).
- Admin/super: all + settings.
- The report button is available at every status; the stamp reflects the status.

---

## 16. Acceptance criteria

1. An October-invoiced casefile appears in the October current-month forecast, becomes the November active claim on
   1 November, and is locked on 6 November.
2. The adjuster can edit Section A/B/C before the lock; the manager/payroll cannot edit Section A after it.
3. Section B can look up a casefile by id, fills every field except the eight amounts, and keeps the original link.
4. A shared/second-adjuster casefile can be claimed in Section B; the warning and audit are visible.
5. Section C produces the sample report formula and the amount payable.
6. A manager unlock returns the group to DRAFT only, sends an in-app and email message tied to the Section B line,
   and pauses auto-forward only for that group.
7. The day-9 and day-13 jobs forward due groups; a held/correcting group is skipped and can be resumed.
8. A claim whose **Section A total** is below RM 20,000 shows a warning; payroll can approve or set PENDING.
9. PENDING lines can be moved all or one by one into the next active claim and count toward its minimum.
10. REJECTED is terminal and absent from the next month; PENDING remains.
11. The PDF matches the sample layout, stamps, totals and approval levels, and paginates with repeated headers.
12. Bookkeeping lists paid/pending groups, receipts, totals and exports.

---

## 17. Implementation delta (current code → target)

**Status 2026-11-29:** the foundation schema, automatic PRE-DRAFT current-month forecast, materialised editable
Section A, full Section A/B/C editors, casefile lookup, Active/Current/Pending tabs, the Section A minimum warning,
the 1/6/9/13 calendar/stage locks, the manager/payroll-clerk unlock/correction loop, targeted correction messages/email,
manual holds, PENDING line transfer, claim documents, the PDF claim report and claims bookkeeping are live. The migrated
Section A component backfill has been run. Remaining: nothing in P5-08.

The current `/claims` slice already provides the group, status machine, Section A derivation, simplified B/C, notes,
receipts, audit and dashboard/detail. The target above requires:

- PRE-DRAFT current-month forecast and activation.
- Materialised, editable Section A with the eight components.
- Full Section B fields and casefile lookup.
- Fixed Section C categories, formula, and documents.
- Stage deadlines, locks, auto-forward, per-claim hold, unlock/correction.
- Minimum warning and admin claim settings.
- PENDING line transfer.
- Claim messages and email.
- Exact PDF report.
- Bookkeeping.
- ETL extension/backfill for the new line fields.

The existing implementation is the foundation; no casefile or admin module is discarded.

---

## 18. Remaining implementation details

No workflow decision remains open as of 2026-11-28. These are implementation/UAT details:

1. Current-month sync when an invoice is cancelled or reversed: flag the line for review; do not silently delete a line
   the adjuster has edited.
2. `TRANSFERRED` groups are audit-only: hidden from Active, Current and PENDING and absent from the report.
3. PDF visual parity against the sample is an acceptance test. Exact font substitution may differ if the original font
   is unavailable; layout, columns, totals, stamps and pagination must match.

---

## 19. Change log

- 2026-11-28 - first V4 claims SRS, agreed from the owner's walkthrough, the sample PDF and the manual workbook.
  Supersedes the V3 claims SRS for V4.
- 2026-11-28 - resolved PENDING transfer (`TRANSFERRED`, separate tab, Section C re-entered), the one-working-day
  correction window, manager/payroll-clerk-only unlock, PRE-DRAFT read-only for managers/payroll, closed-without-invoice
  claims at zero invoice amount, claim-scoped Section A edits, confirmed stamps, claim-access report visibility and the
  bookkeeping/adjuster report read-only rules.
