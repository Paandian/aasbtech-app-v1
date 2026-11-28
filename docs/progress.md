# Progress — V4 implementation

**Last updated:** 2026-11-29
**Latest code commit:** `d1f0a24` - CI green, working tree clean; the claims handoff and laptop database sequence are in §9.
**Status:** Phase 3 complete (P3-15 scripts written; first staging run pending a host). Phase 4 stage 1 complete locally:
`scripts/migrate-v3/` loads every V3 slice from `v3_raw` and all gates pass. Stage 2 is the orphan-file review, a fresh
dump and manifest at one freeze, and the staging rehearsal. **Phase 5 is in progress:** casefile list/detail, edit,
documents (read/download/upload/delete), workflow transitions, permission-based assignee pickers and claim capture at
complete investigation are built. The final UI direction is the **ADJors corporate shell** (Design-05: Design-03 hero +
Design-02 body), now ported into Vue with the shared header/footer, sortable queue, collapsible detail cards and unified
dialogs; **`design.md` is the canonical design system**. **Admin ADM-0 through ADM-8 are complete** (layout, overview,
users, roles, master data, global audit, system operations, integrations, tenant profile, bulletins and the committed
Playwright flow; see `docs/admin-dashboard-plan.md`). **New casefile creation and branch handoff are complete** (the
V3 Add Case field set, `POST /casefiles`, the REGISTERED event, HQ-only create, the full-record Assign branch without
Assign TO, and branch acceptance by an adjuster from the same branch). A global toast host now confirms every casefile action; short numeric breadcrumbs with a prominent full reference,
the reliable Open documents button and grouped Active sessions are also live. **Role rules are final:** only branch
manager/clerk accept, assignees must match adjuster / branch clerk-manager / editor-branch-manager, and branch roles
cannot create, edit or cancel a file. **Comments and the per-file audit feed (P5-06) are
complete**, including the migrated V3 thread (1,622 non-empty comments) and admin View all. **Queue stats/TAT and
Detail-Search (P5-05) are complete**: four Home cards from one aggregate call, effective-dated TAT urgency on the list,
and a filtered `/casefiles/search` page with the V3-style Excel File Report export. **NRIC decryption (P5-02) is live**:
a dedicated `casefile.nric.read` permission reveals one sealed field at a time on a file the caller may already read,
never in list/search/export responses, and every reveal writes an `NRIC_REVEALED` event. **Monthly claims (P5-08) is in
progress**: the agreed V4 workflow is documented in **`docs/claims-v4.md`** (active/current lists, PRE-DRAFT forecast,
1/6/9/13 calendar, section locks, unlock/correction, PENDING accumulation, RM 20,000 Section A warning and the PDF report).
The PRE-DRAFT forecast, full Section A/B/C editors, casefile lookup, the Section A minimum warning, the 1/6/9/13
calendar/stage locks, the manager/payroll-clerk unlock/correction loop, targeted correction messages/email and manual
holds, PENDING line transfer, claim documents and the PDF report are live on `/claims`; bookkeeping remains.
Deferred V4-only features (delete-request notifications, personal notification bell, remaining product modules) are
listed in `docs/parity.md`.
**Spec baseline:** `Paandian/srs` @ `ae59511` (see `docs/README.md`)
**Database:** MySQL 8.0.46 — Docker on this machine, portable MySQL 8 on others (`docs/dev-environment.md`)

This file is the implementation state. The SRS `progress.md` and `task.md` describe the _specification programme_ and are
deliberately frozen at the baseline commit; they still say "Phase 3 not started". Read both: the SRS for what the system
must do, this file for what has been built.

---

## 1. Completed

### Repository and toolchain

| Task                    | Evidence                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-01 monorepo          | `package.json`, `pnpm-workspace.yaml`, `README.md`, `LICENSE-NOTE.md`, `.gitignore`                                                                              |
| P3-02 workspaces        | `apps/api`, `apps/web`, `packages/contracts`; `pnpm build` green, topological                                                                                    |
| P3-03 TypeScript strict | `tsconfig.base.json` — strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`                                    |
| P3-04 lint/format       | `eslint.config.js` (flat, `no-explicit-any` error, import order, no cycles), Prettier 120 cols; `pnpm lint` and `pnpm format:check` clean                        |
| P3-14 CI                | `.github/workflows/ci.yml` — Node 22, pnpm via corepack, MySQL 8 service, migrations/seed/parity, typecheck/lint/format, 100 API + 18 web tests, build, artifact |

**Deviation:** P3-03 asked for `paths` aliases. Workspace package names (`@aasb/contracts`) are used instead — one
resolution mechanism that behaves identically in tsc, Vite and Node.

### Schema and data

| Task                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-05 schema          | `prisma/schema.prisma` — 41 models, 58 foreign keys, tenant scope on every business table                                                                                                                                                                                                                                                                                                            |
| P3-06 first migration | `prisma/migrations/20261124103456_init/` applied to MySQL 8.0.46; all 41 tables `utf8mb4_0900_ai_ci`                                                                                                                                                                                                                                                                                                 |
| P3-07 seed            | `prisma/seed.ts` - 1 tenant, 12 roles, 37 permissions, 159 role permissions (ADM-5 D7 removed five integration grants; the branch role change removed `casefile.create`, `casefile.assign.branch`, `casefile.update` and `casefile.cancel` from the two branch roles), 9 phases, 37 transitions (20 actions), 15 document types; second run writes nothing (verified by unchanged `MAX(updated_at)`) |
| P3-08 contracts       | `packages/contracts/src` — 8 modules; the seed imports its permission and phase lists, so there is one definition                                                                                                                                                                                                                                                                                    |

**Deviations from `to-be/00`, all recorded in `docs/decisions.md`:** no `CHECK` constraints, no generated
`active_key` (plain unique column maintained by the assignment service), no stored claim `total`, `snake_case` fields,
no FK on actor columns, five added tables (`idempotency_key`, `migration_issue`, `legacy_claim`, `password_reset_token`,
`mfa_recovery_code`).

### API

| Task                        | Evidence                                                                                                                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-09 skeleton              | `apps/api/src/app.ts` (factory), `server.ts`, `config.ts`, `logger.ts`, `http/`; `/healthz`, `/readyz`; 404 and errors in the standard envelope with a request id                                                    |
| P3-10 permissions and scope | `auth/context.ts`, `auth/authenticate.ts`, `auth/require-permission.ts`, `scope/casefile-scope.ts`; 18 unit/integration tests                                                                                        |
| P3-11 session and account   | `auth/{tokens,password,refresh-token,cookies,audit,service,routes,totp,recovery-codes,mailer}.ts`, `crypto/secret-box.ts`; 87 tests; live sign-in, rotation, reuse, logout, change-password, reset and TOTP verified |
| P3-12 worker and outbox     | `worker/{worker,outbox,sender}.ts`; `SKIP LOCKED` claim, retry/backoff, boot requeue, `job_run` per batch; 96 tests; live success, failure, retry and continuous polling verified                                    |

Verified behaviour of P3-09 by live request: `GET /api/v1/nope` → `404 {"error":{"code":"NOT_FOUND",...},"request_id":"…"}`
with the same id in the `x-request-id` header; `/readyz` → `{"status":"ready","checks":{"db":"ok"}}`.

P3-10 verified by tests: a caller without the permission gets `403 FORBIDDEN`; no auth context gets `401`; a branch user
with no branch resolves to **match nothing** rather than everything; scope is computed from permissions only — the
function has no access to the request.

P3-11 verified by live requests against the portable server:

- **Session:** sign-in returns the payload and an `httpOnly` cookie; a valid token reaches the 404 handler, a bad one gets
  `401`; rotation adds a row to the same family; replaying a rotated cookie returns `401` and revokes the family, so the
  newest cookie stops working; logout returns `204`.
- **Change password:** the current family survives, a second signed-in family is revoked, and the new hash verifies.
- **Reset:** the mailed link is stored only as a hash, works once, revokes every session, and a replay returns `400`.
- **TOTP:** enrolment returns a sealed secret and an `otpauth://` URI; the wrong code is rejected; confirming enables
  MFA and returns ten recovery codes; sign-in without a code returns `401 MFA_REQUIRED`; a TOTP code and a recovery
  code each work, and a reused recovery code is rejected.
- `audit_event` holds `AUTH_SIGNIN`, `AUTH_FAILED`, `AUTH_LOGOUT`, `AUTH_PASSWORD_CHANGED`, `AUTH_RESET` and
  `AUTH_MFA_ENABLED`; the seeded admin hash is `$2b$10$`.

P3-12 verified against the portable server: a queued EMAIL row was claimed, delivered and marked `SENT` with `sent_at`; a
row for a user without an email was claimed, failed, got `last_error` and a retry one minute later; a BELL row was left
`QUEUED`. The batch wrote one `job_run` with status `FAILED` and `{claimed: 2, sent: 1, failed: 1}`; an immediate re-run
claimed nothing, and a row forced to `SENDING` was requeued at boot. The continuous worker picked up a new row within one
five-second poll.

### Phase 5 — read-only casefiles (started 2026-11-25)

| Piece                                             | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/casefiles`                           | `apps/api/src/casefiles/{store,routes}.ts`; filters `phase`, `work_state`, `branch_id`, `department_id`, `file_classification_id`, `insurer_id`, `q`, `archived`; sort whitelist; `page`/`page_size` (max 100); unknown filter → 400. Scope comes from the token, never the query.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /api/v1/casefiles/:id`                       | detail with branch/insurer/classification/state/district names, assignment history with user names, the investigation claim with a computed total, and document counts per section. NRIC ciphertext is never returned — only `*_nric_on_file`; plaintext comes exclusively from the audited reveal route.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| NRIC reveal (P5-02, 2026-11-28)                   | `POST /casefiles/:id/nric/reveal` (`casefiles/nric.ts`, `components/NricReveal.vue`, `CasefileNric{Field,Reveal}` contracts). New `casefile.nric.read` permission: HQ clerk/manager/admin/super, branch clerk/branch manager and adjuster. It still applies the normal row scope, so Detail-Search being tenant-wide does not widen decryption. One field per request, `Cache-Control: no-store`, and every call writes `NRIC_REVEALED` with `{ field }` only — never the value. The UI shows Reveal/Hide per person and "On file" for callers without the permission; list/search/export stay value-free. Live check: a disposable manager revealed casefile 192938 (200, `no-store`, 14 characters) and the activity feed showed `NRIC_REVEALED` with field `insured`; the fixture user and verification event were removed afterwards.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Monthly claims (P5-08, foundation 2026-11-28)     | **Spec: `docs/claims-v4.md`** (agreed 2026-11-28; supersedes the V3 claims SRS). `apps/api/src/claims/{scope,rules,section-a,store,commands,routes}.ts`, `packages/contracts/src/claims.ts`, `apps/web/src/views/Claim{List,Detail}View.vue`. Migration `20261128120000_claim_event` adds `claim_event` and a tenant/month index. `GET/POST /claims`, `GET /claims/adjusters`, `GET /claims/:id`, `GET/POST /claims/:id/transitions`, `PUT /claims/:id/section-b` and `/section-c`, `POST /claims/:id/notes`, `POST /claims/:id/receipts` and `POST /claims/:id/receipts/:receiptId/cancel`. One permission-based state machine replaces V3's two controllers: owner submit, manager review, two payroll steps, paid; `claim.admin.override` forces a step only with a reason. Scope is `claim.read.own` or `claim.read.all`, with branch managers kept to their branches. Section A derives from invoiced casefiles while a draft and is frozen into `monthly_claim_line` on submit; Sections B/C are manual and editable only in draft. Payment creates an `RCP-YYYY-NNNNN` receipt; receipts can be cancelled with a reason. Every action writes `claim_event`. Live check: a scratch group ran DRAFT to PAID through all five roles with a receipt, then was deleted; 1,952 migrated drafts derive Section A (e.g. group 2491: 7 lines, RM 620.00). The agreed target adds the PRE-DRAFT current-month forecast, editable materialised Section A, full Section B, fixed Section C, stage locks/unlock, PENDING transfer, minimum RM 20,000 warning, documents, PDF report and bookkeeping. |
| Claims V4 schema foundation (2026-11-28)          | Migration `20261128130000_claims_v4_foundation`: group `processing_month`, `stage_due_at`, `hold_until`, `correction_open`, `returned_from`, `return_reason`, `unlocked_by/at`; line reference fields, the eight report components, original/moved lineage and edit audit; `claim_message`; attachment `kind`/`category`/`deleted_at`. Patched the existing DB after a failed `DROP INDEX` (the old FK-required index is kept). Admin settings now include `claims.minimum_amount` (RM 20,000), lock/forward days and the correction window. Contracts add `TRANSFERRED`, the `view` filter, full line fields, messages and Section A/B/C update shapes. Typecheck, lint, Prettier, 373 API + 54 web tests and both builds pass. Next: PRE-DRAFT/current-month service, materialised Section A, full Section B/C and scheduler.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Claims V4 current month and sections (2026-11-28) | `POST /claims` now creates a **PRE-DRAFT** forecast for the current invoice month (past months create DRAFT); `POST /claims/:id/activate` (admin override) activates it, syncs Section A and sets the day-6 deadline. `GET /claims` supports `view=active                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | current | pending | paid | rejected`; the dashboard has Active/Current/Pending tabs. Section A is materialised from invoiced casefiles (`syncSectionA`, no overwrite of corrections); `PUT /claims/:id/section-a`edits the eight components;`PUT /claims/:id/section-b/full`looks up a casefile by id, fills every reference field, leaves the eight amounts manual and links the original line;`PUT /claims/:id/section-c/full` replaces dynamic/fixed rows. The minimum is **Section A only** (RM 20,000 from settings), shown as progress/warning, not a block. New counts (`active`, `current`, `minimum_amount`) and `section_a_total` are in the list/detail. Smoke-tested create → activate → edit A → add B/C → totals, then deleted. |
| Claims tab month contract (2026-11-28)            | `GET /claims?view=` now enforces the invoice-month contract instead of filtering only by status: **Active** = last month's invoice month (`processing_month`), **Current** = the accruing month, **Pending** = older than the processing month. Tab counts use the same contract. This stops a November-invoiced DRAFT group from appearing under Active; a casefile invoiced in October but closed in November correctly stays in the October claim. Unit-tested around the KL month boundary; live check shows Active October only, Pending September-and-older, Current empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Claims current-month forecast (2026-11-29)        | `GET /claims` materialises a **PRE-DRAFT** group for every adjuster with a claimable invoice in the accruing month, before counts and the page query, and writes a SYSTEM `FORECAST_CREATED` event. The Current tab is no longer empty just because nobody clicked New claim group; later invoices join the live Section A derivation. The forecast's processing month is derived as **invoice month + 1**, so it stays PRE-DRAFT for the whole accruing month and the calendar cannot activate it early; a current-month group found in an active status is repaired to PRE-DRAFT and audited as `FORECAST_REPAIRED`. Live: Current 69 November groups, Active 71 October groups, Pending 214 September-or-older. V3 was re-checked: Section A uses `dateFinal` (invoice date), not `dateClosed`; a file invoiced in October and closed in November stays in October.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Claims unlock and correction (2026-11-29)         | Manager (`MANAGER_REVIEW → DRAFT`) and payroll clerk (`PAYROLL_CLERK_REVIEW → DRAFT`) can reopen a draft with a required comment. The group stores `correction_open`, `returned_from`, `return_reason`, `unlocked_by/at` and a `stage_due_at` of now plus `claims.correction_hours` (default 24). The adjuster's normal submit returns to `returned_from` with a fresh window (`CLAIM_RESUBMITTED`); the unlock is `CLAIM_UNLOCKED`. The calendar skips an open correction and, on expiry, returns it to the reviewer (`CLAIM_CORRECTION_EXPIRED`) instead of leaving it open. The detail screen shows a correction banner and the adjusted submit label; event labels were added. Four plan tests and expanded rules/calendar tests cover the loop. Targeted line messages/email and the manual hold control remain.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Claims calendar and stage locks (2026-11-29)      | `apps/api/src/claims/calendar.ts`: day-1 activation (PRE-DRAFT for a started processing month -> DRAFT, stage due day 6), day-6 DRAFT -> MANAGER_REVIEW, day-9 manager/payroll-clerk forward and day-13 payroll forward. The job is minute-granular in the worker (`claims.calendar`, `job_run` only when it moved something) and the claims list runs a tenant catch-up, so a missed midnight run is picked up on the next load. Claim settings supply the lock/forward days; `hold_until` skips a group, an open correction is skipped until its window expires, and every write is conditional on `row_version`, writing a SYSTEM `CLAIM_ACTIVATED`/`CLAIM_STATUS_CHANGED`/`CLAIM_CORRECTION_EXPIRED` event. Seven calendar tests cover activation, lock, both forwards, future deadlines, an open correction and expiry, and a row-version race.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Notification queue module (2026-11-29)            | `apps/api/src/notifications/queue.ts` is the single producer for a user notification: it writes the **BELL** row (the P5-10 bell/digest reads it) and, when the user has an email, the **EMAIL** outbox row. Claim messages and unlock corrections use it, so the bell slice has one path to plug into; the bell read API/UI itself is still P5-10. Two tests cover the email/no-email cases.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Claims PENDING transfer (2026-11-29)              | `POST /claims/:id/transfer-lines` moves selected Section A/B lines from a PENDING group into the adjuster's active DRAFT for the current processing month (or an explicit target), only inside the edit window or a correction. Copies keep `original_group_id`/`original_line_id`/`moved_from_group_id`; source lines get `moved_to_group_id` and are excluded from the source total. The target list total adds moved Section A lines to the derived invoice total and line count. Events `CLAIM_LINES_MOVED`, `CLAIM_LINES_RECEIVED` and `CLAIM_TRANSFERRED`; the PENDING detail has a line-picker dialog.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Claims documents (2026-11-29)                     | `POST /claims/:id/attachments` (multipart, `kind` CLAIM_DOC/PAYMENT_PROOF, optional category/line), `GET /:id/attachments/:attachmentId/download` and `DELETE`. Reuses the shared document storage (`claims/{groupId}/{sha256}`), 25 MB ceiling and the casefile extension/MIME allowlist. Owning adjuster uploads claim documents while PRE-DRAFT/DRAFT; management/payroll may add payment proof. The detail returns active attachments and has a Documents card with upload/download/remove. Events `CLAIM_ATTACHMENT_UPLOADED`/`DELETED`. Three shared file-rule tests and a route upload test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Claims PDF report (2026-11-29)                    | `GET /claims/:id/report.pdf` builds the V3 claim form with `pdfkit`: A4 landscape, tenant/adjuster/month/branch header, status stamp, Section A/B 18-column tables with repeated headers, Section C dynamic rows and payable block, approval levels from events, and `Page X of Y` footers. File name `Claims_Report_YYYY-MM_<Adjuster>.pdf`; `TRANSFERRED` has no report. The detail has a **Download PDF report** action. Five report tests cover stamps, filename, rendering, 120-row pagination and the transferred refusal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Claims correction messages and holds (2026-11-29) | `POST /claims/:id/messages` sends a targeted correction message, optionally tied to a Section B/C line; it writes `claim_message`, a `CLAIM_MESSAGE_SENT` event, and a BELL + EMAIL notification (email only when the recipient has an address). The detail screen lists the thread, notes the line and marks messages to the caller read. A manager/payroll clerk/payroll manager can `POST /claims/:id/hold` (`until`, `reason`, max 90 days) and `POST /claims/:id/hold/release`; both bump `row_version` and write `CLAIM_HOLD_SET`/`CLAIM_HOLD_RELEASED`. The calendar already skips a future hold. The unlock transition now also creates a message to the adjuster. Two helper tests and label tests cover the notifications and wording.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Claims V4 editors (2026-11-28)                    | `ClaimSectionAEditor.vue`, `ClaimSectionBEditor.vue` and `ClaimSectionCEditor.vue` replace the simplified dialog. Section A edits the eight components; Section B looks up a casefile by id (`GET /claims/casefile/:id`, report fields only), shows reference/type/vehicle/insurer/invoice/place, warns when the casefile is already in another claim, and leaves the eight amounts manual; Section C has the fixed categories and dynamic rows, with the travel advance stored negative so totals are correct. Managers/payroll clerk see B/C Edit in their stages; only the owner sees Section A. Removed the adjuster's Activate draft button: activation is the admin/system `POST /claims/:id/activate`. Visual check at 1440px: detail and A/B/C dialogs, no console errors; probe group/user removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Tests                                             | 22 new (140 API total): scope, archived mapping, search-as-id, sort whitelist, 400/401/404 envelopes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| List and detail screens                           | `apps/web/src/views/Casefile{List,Detail}View.vue`, `components/AppShell.vue`, `api/casefiles.ts`, `lib/format.ts`; server pagination and filters, stage pills with the V3 labels, keyboard-focusable ref links, detail with assignment history, claim amounts and document counts; 9 formatting tests (31 web total).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Client-facing identity                            | `reference` built server-side as `AA/{department name}/{classification code}/{id}/{yy}/{branch code}` — V3 parity (`client:src/views/detail/CaseDetail.vue#L15`, `client:src/views/claims/MonthlyClaimsDashboard.vue#L2338`), with the creation year taken in Kuala Lumpur. Verified: `AA/TPBI/BI/236982/26/KL`. Dates render `DD/MM/YYYY`, timestamps `DD/MM/YYYY HH:mm` in KL, vehicle numbers upper-cased at render.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| List parity                                       | Active files by default (`archived=false`), Archive toggle switches to the closed set — V3 Home behaviour (`srs/03-functional-spec/04-casefile-lifecycle.md#L48`). Verified 1,838 active / 43,788 archived. Phase popover escapes a short window and carries a clear (×). Per-screen V3→V4 status: `docs/parity.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Documents (read/write)                            | `GET /casefiles/:id/documents`, `GET /documents/:id/download`, `POST /casefiles/:id/documents`, `DELETE /documents/:id`; `apps/api/src/storage/storage.ts` is the seam — local stream/write in development, `X-Accel-Redirect` for reads in production (Nginx `internal` alias in `deploy/nginx`), in-memory in tests. Upload is 25 MB with the V3 extension allowlist and section-role rules, writes `{casefile_id}/{sha256}`, and records `DOCUMENT_UPLOADED`; delete is soft, admin/manager-only, and records `DOCUMENT_DELETED` (decision 34). Rows without a hash show "file unavailable"; missing bytes answer `410 DOCUMENT_FILE_MISSING`. Verified end to end: multipart PDF uploaded (19 bytes, SHA-256 stored, event written), download, soft delete (list empty, both events present), temp rows and file removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Workflow writes                                   | `GET /casefiles/:id/transitions` (what this caller may do) and `POST /casefiles/:id/transitions`. Rules in `casefiles/transition-rules.ts` (row lookup, permission, required comment, assignee role, `expected_version`), persistence in `casefiles/transitions.ts`: casefile update, assignment create/end/stamp, `casefile_event`, and the idempotency record in **one transaction**. Verified with a 15-step cycle on a throwaway casefile: `row_version` 16, 15 events, invoice `SMOKE-INV-1` recorded, 0 active assignments after close, replay refused, test row deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Workflow buttons                                  | Detail screen renders the available actions as hairline keys; dialogs collect the assignee (+ branch), the remark or the invoice values, then post with a generated `Idempotency-Key` and an `expected_version`. Verified in the browser on casefile 236982: `Pending Editing → Assign clerk → Clerk Acceptance`, assignments timeline showed the new active clerk, the action set changed from 3 to 2. Two pickers back it: `GET /reference/branches` and `GET /reference/assignees?role=` (any `casefile.assign.*` permission).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Edit casefile                                     | `PATCH /casefiles/:id` (`casefiles/update.ts`): `casefile.update`, token scope, `expected_version`, and a `CASE_EDITED` event whose payload lists only the columns that changed. One master lookup: `GET /reference/master`. Dialog `CasefileEditDialog.vue` follows the V3 field order and is available at every active stage. Verified: comment saved and rendered, `CASE_EDITED {"fields":["insurer_comment"]}`, `row_version` 2 → 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Casefile creation (2026-11-27)                    | `POST /casefiles` (`casefiles/create.ts`, shared `casefiles/fields.ts`, `CasefileCreateSchema`); `NewCasefileDialog.vue` and the **New casefile** button, hidden for a role without `casefile.create`. V3's required fields: department, insurer, claim number, date of assignment, date of loss and insurer comment; branch/classification optional. Creates `INTAKE` / `UNASSIGNED`, stores the assignment date in `received_at` and `insurer_assigned_at` (CMP-11), records the `REGISTERED` event and builds the AASB reference. Creation returns to the queue with a success toast (Open action) and an optional "Open the casefile after saving" checkbox. Only HQ roles (admin/manager/clerk) may create; branch roles cannot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Branch handoff and UI corrections (2026-11-27)    | **Assign branch** now opens the full record editor (`CasefileEditDialog` in `assign-branch` mode): branch is mandatory, no Assign TO, and the fields + branch + `INTAKE/ASSIGNED` + `BRANCH_ASSIGNED` event are one transaction. The BRANCH person assignment is gone; branch is a casefile field. `BRANCH_ACCEPT` remains the first person assignment and now enforces server-side that the adjuster belongs to the file branch and a branch-scoped caller belongs to that branch. The branch role bundles drop `casefile.create`, `casefile.assign.branch`, `casefile.update` and `casefile.cancel`. Also fixed: reference sort is by numeric id (newest first on first click), the detail breadcrumb uses `Casefiles / <id>` and the full AASB reference is the prominent line below it, "Open documents" is a button that opens and scrolls the card, a 404 fails without a long retry, and Active Sessions groups by user+device+IP with a count and revoke-all. **Adjuster and clerk transfer** is live: `POST /casefiles/:id/transfers` ends the old assignment with `TRANSFERRED`, opens the new one in the same branch and writes `ADJUSTER_TRANSFERRED`/`CLERK_TRANSFERRED` without changing the stage; branch transfer remains impossible. A global toast host (`stores/toast.ts`, `ToastHost.vue`) is now in `App.vue`.                                                                                                                                                                                                                                                            |
| Role rules and action feedback (2026-11-27)       | Only a **branch manager or branch clerk** may accept a branch; HQ admin/manager/clerk can no longer accept. Assignee pickers and the API enforce the role vocabulary: **adjuster** only for adjuster, **branch clerk or branch manager** only for clerk, **editor or branch manager** (branch manager in the file branch only) for editor. Branch roles also lose `casefile.update` and `casefile.cancel`, so they cannot edit or cancel a file. Every casefile action now emits a toast: create, edit, each workflow transition/cancel, assign branch, transfer, upload, document delete, comment add and comment delete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Detail card and action layout (2026-11-27)        | The casefile detail now starts with Insured Details, Insured Driver Details, Insurer Details, Comments, Documents and Investigation claim collapsed; Case Information, Additional details, Assignments, Recent activity and File summary stay open. Every available workflow transition is a large filled tone-coded button with an icon above its verb (WorkflowActionIcon.vue and the action metadata in lib/actions.ts), replacing the one-primary/rest-secondary row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Session and assignment fixes (2026-11-27)         | Sign-in now revokes the previous active family for the same user + browser + address, so one device cannot accumulate rows; the one-off `20261127121000` migration deduplicates existing families. Active Sessions groups by user/device/address and its subtitle says so. The editor picker passes the file branch, so branch managers in that branch appear when no global editor user exists. Closed/cancelled casefiles hide Transfer in the UI and the transfer API rejects them with `422`. Admin Users gained branch and department filters alongside role/status/search/sort.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Document remarks (2026-11-27)                     | `document.remark` (V3 `documents.Remark`) added by `20261127120000`, with a guarded backfill from `v3_raw` (82,013 rows locally); the ETL now copies it too. Upload dialog sends the optional remark, document rows show it, and the upload event records it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| CI and E2E fixtures (2026-11-27)                  | The failed CI run had no V3 ETL, so `/reference/master` returned empty arrays and the casefile Playwright test could not choose a department/insurer. `scripts/e2e/fixtures.ts` now creates `E2E-DEPT` and `E2E-INS` and removes them in teardown; the spec selects those by name. This is why CI can register a casefile without the migrated reference data.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Queue stats, TAT and Detail-Search (P5-05)        | `GET /casefiles/stats` returns the four Home signals in one scoped aggregate: active, archived, TAT due today (active files at/past the effective maximum) and new/pending docs (NEW + PENDING DOCUMENTS). `casefiles/tat.ts` matches the effective-dated insurer × classification rule on the received/assignment date and counts Kuala Lumpur calendar days (no threshold means never due; closed/cancelled files freeze on the closing date); summaries and detail carry `days_open`, `tat_alert_days`, `tat_max_days` and `tat_state`. The queue stacks a prominent days pill under the DOA and uses a 6px TAT accent; and **Days open** is the Home default (largest first, including files with no threshold); **TAT due** remains the urgency sort. `/casefiles/search` is the tenant-wide Detail-Search surface: keyword, insurer, branch, department, classification, adjuster, status, vehicle, AASB reference and DOA window filters; results open a read-only summary dialog with final reports (download + toast count), not the scoped casefile page. Export current page or the full filtered set via `GET /casefiles/search/export` as the V3 **File Report** `.xlsx` (20 columns, title/filter rows, frozen header, `DDEEFF` header fill, thin borders, exact widths, days-descending rows). The regular list/detail routes keep their caller row scope.                                                                                                                                                                                                                      |
| Home and Detail-Search corrections (2026-11-28)   | Removed the sign-in "Workspace:" line (it was ADM-6 tenant context, not needed for the single AASB firm). Home now defaults to Days open (largest first); DOA and days are stacked with a prominent days pill; hover washes the whole row while the 6px TAT accent stays red/amber; adjusters are upper-case; the scope count is a prominent chip. The fourth card is **New / pending docs** (NEW + PENDING DOCUMENTS), not a holder count. The top nav now carries **Casefiles / Detail search / Admin** from every page, left-aligned after a 1px brand divider. Home keeps its caller scope even after a Detail-Search visit: the two query keys are scope-separated, placeholder data never crosses scopes, and each surface clears the other's filters/keyword on entry, so tenant-wide search rows cannot flash or filter the scoped Home. Detail-Search now spans the whole tenant (tenant isolation only) and opens a read-only dialog instead of the casefile page, with the V3 filter set, dependent pickers, V3 File Report Excel export (current page or all filtered), and a wider XL dialog with a summary strip, tone-coded detail cards and a left Final reports rail with a `N final report(s) available` / `No final reports found for this case` toast.                                                                                                                                                                                                                                                                                                                     |
| Comments and audit (P5-06)                        | `casefiles/{comments,activity}.ts` + routes; comments are casefile-scoped, any reader may post, `casefile.update` soft-deletes; `COMMENT_ADDED`/`COMMENT_DELETED` feed the audit. `GET /casefiles/:id/activity` returns the latest events with actor names. The V3 `comments` table is migrated by `loadComments` (1,622 non-empty; 12 empty skipped). Vue Comments card, Recent activity card and admin View all dialog. 212 API + 44 web tests; live checked on case 211999.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| RBAC rules                                        | Assignee-only acceptance is enforced **and** hidden; assignee pickers are permission-based, branch-scoped for adjuster/clerk/file editor, with the global editor role across branches and branch managers only in the file branch. Living ruleset: `docs/rbac.md` (includes the V3 area-of-loss/state defect and the flag-model gap).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| District correction                               | `regions.branchId` holds a **state** id (155/155 districts resolve to the 15 states; Johor owns 15). `district.state_id` now references `state`; the ETL no longer invents branches 1 and 15; the edit dialog filters Area of loss by State. Verified after a full reload: 13 branches, 155 districts all with a state, 45,626 casefiles, gates green. Decision 32.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Claim capture** is now part of `COMPLETE_INVESTIGATION`: the eight V3 amounts are required
(`TransitionClaimSchema`), `casefile_claim` is upserted in the same transaction, and the `INVESTIGATION_COMPLETED`
event stores `claim` plus `previous_claim` when replacing an earlier completion. The dialog has the eight fields and
V3’s all-zero confirmation. Verified on a throwaway casefile: amounts stored, a second completion preserved the first
set in `previous_claim`, test rows deleted. 212 API + 44 web tests. Decision 33.

Verified against the migrated target: **45,626** casefiles (43,788 archived, 1,838 open), real branch/insurer/adjuster
names resolved, a branch user with no branch sees **0**, and `q=2019` returns 28. Master data, monthly claims and reports
are the next slices; comments/audit (P5-06) and admin users (ADM-1) are done.

### Admin dashboard (ADM-0/ADM-1/ADM-2/ADM-3/ADM-4/ADM-5/ADM-6/ADM-7/ADM-8, 2026-11-26-27)

| Piece                | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADM-0 foundation     | `apps/web/src/views/admin/AdminLayout.vue`, grouped `SideNav`, `AdminPageHeader`, `apps/web/src/styles/admin.css`; `/admin` route branch with `adminArea` + per-module `permission` meta; top nav Admin only for an admin permission. System group is super-only and locked; all planned modules have a guarded route and an honest `AdminPlannedView`. Overview reads one `GET /admin/overview` with real tenant counts and the worker's last run.                                                                                                                                                        |
| ADM-1 users & access | `apps/api/src/admin/{routes,users,audit,overview}.ts`, `packages/contracts/src/admin.ts`, `apps/web/src/views/admin/AdminUsersView.vue`, `api/admin.ts`. List/search/role/status filters, server sort and pager; create sends the existing single-use invite (no password field); edit roles/branches/departments, write-only NRIC, deactivate/reactivate, send reset, super-only MFA reset. Role, scope or status changes revoke the user's refresh tokens; every mutation writes `audit_event`.                                                                                                          |
| ADM-2 master data    | `apps/api/src/admin/master.ts`, `packages/contracts/src/admin-master.ts`, `apps/web/src/views/admin/AdminMasterView.vue`, `apps/web/src/lib/adminMaster.ts`. Branches, departments, classifications, states, districts, insurers, handlers, TAT thresholds and document types: list/search/status/parent filters, server sort and pager, real usage counts, create/edit, deactivate/reactivate. Codes are unique per scope and upper-cased; TAT windows are overlap-checked; every mutation writes `audit_event`. The `state.is_active` migration is applied.                                              |
| ADM-3 global audit   | `apps/api/src/admin/audit-log.ts`, `packages/contracts/src/admin-audit.ts`, `apps/web/src/views/admin/AdminAuditView.vue`, `apps/web/src/lib/audit.ts`. Two tabs over `audit_event` and `casefile_event`; date range, actor, action/event code, entity type/id, casefile reference (id or AASB reference) and source filters; newest/oldest, pager. Rows resolve actor names and casefile references; detail shows redacted before/after or payload. Read-only; super-only CSV export capped at 10,000 rows.                                                                                               |
| ADM-4 system         | `apps/api/src/admin/{settings,email,jobs,sessions,operations}.ts`, `apps/api/src/system/{maintenance,routes}.ts`, `packages/contracts/src/admin-system.ts`, eight `apps/web/src/views/admin/Admin*View.vue` pages. Typed settings, maintenance guard/public banner, email transport + test, claim timing, job/outbox history + retry, active refresh-token families + revoke, storage health and system status. Every route requires both its permission and the `super_admin` role.                                                                                                                       |
| ADM-5 integrations   | `apps/api/src/admin/integrations.ts`, `packages/contracts/src/admin-integration.ts`, `apps/web/src/views/admin/AdminIntegrationsView.vue`; `integration_row.review_comment`/`reviewed_by` migration. Batches and rows with status/search/batch filters and pager; redacted row payload; approve (optional comment) and reject (required reason); audit rows. Approval links exactly one casefile by trimmed claim number. D7 enforced: only admin/super keep `integration.*`; clerk/manager grants removed in the seed.                                                                                    |
| ADM-6 tenant profile | `apps/api/src/admin/tenant.ts`, `apps/api/src/tenant/profile.ts`, `packages/contracts/src/tenant.ts`, `apps/web/src/views/admin/AdminTenantView.vue`; tenant `slug`/`short_name`/`footer_note`/`logo_url` migration plus an AASB legal-name backfill. Super-only read/update, live footer preview, `ADMIN_TENANT_UPDATED` audit. `SessionUser.tenant` and `GET /public/tenant[?slug=]` drive the footer and sign-in; `tenant_slug` scopes sign-in and forgot-password. Seed now creates the legal name and `AASB` short name.                                                                              |
| ADM-7 bulletins      | `apps/api/src/bulletins/{service,routes}.ts`, `packages/contracts/src/admin-bulletin.ts`, `apps/web/src/views/admin/AdminBulletinsView.vue`; `bulletin` model/migration. Admin list with status/severity/search filters, create/edit/deactivate, role/branch audiences, window checks and `ADMIN_BULLETIN_*` audit rows. Public `/public/bulletins` is everyone-only, cached and rate-limited; `GET /bulletins` applies the signed-in audience. `SignInBulletins` and `WorkspaceBulletins` render the two feeds.                                                                                           |
| ADM-8 browser flow   | `playwright.config.ts`, `e2e/*.spec.ts`, `e2e/test-data.ts` and `scripts/e2e/fixtures.ts`; `@playwright/test` and `tsconfig.e2e.json`. Four serial specs cover the admin user/notice write path, casefile registration from the queue, the audit feed, the everyone-only sign-in board, the manager-scoped workspace feed, no Admin nav for a manager, and 403 vs 200 on super-only vs permission routes. Global setup/teardown creates and removes disposable `zz_e2e_*` users, the `E2E-HQ` branch, `E2E ` notices, `E2E-` casefiles and audit rows. CI installs Chromium and runs `pnpm test:e2e`.      |
| Guards               | Super-role grant/removal only by a super admin; non-super cannot manage a super; no self-deactivation; last active super admin protected; branch-scoped roles need a branch; unknown list filters 400. Verified live: admin sees 11 roles and no super role, while super sees 12; 403/422 responses confirmed.                                                                                                                                                                                                                                                                                             |
| Visual check         | Super admin live run: Admin nav → overview, users table, edit dialog, create `zz_ui_user` through the form, deactivate with inline confirmation, roles page (12 cards), planned Branches page, 390px mobile (collapsed Admin menu). No console errors. Probe users and rows removed afterwards.                                                                                                                                                                                                                                                                                                            |
| Layout pass          | Admin rail is foldable (72px icon rail ↔ 236px), lands expanded with every group closed on the overview; group cards are collapsible and tone-coded (violet/green/amber/teal/rose/slate); items carry icons. `AdminPanel` gives every admin card and metric the same tinted header rhythm as `AppDialog`; the user dialog gained a subtitle and tone-matched form sections. Verified at 1440px and 390px.                                                                                                                                                                                                  |
| Table alignment      | All eleven admin tables now use `table-layout: fixed` with an explicit `<colgroup>`; header cells share the same 12px rail as data cells, and `.admin-sort` fills the header cell via negative margins. Verified at 1440px on Job runs (empty), Users, Sessions, Audit, Integrations and Master Data: header and first-row cell x/width match exactly, no header clipping; 390px still renders cards with no horizontal overflow.                                                                                                                                                                          |
| ADM-2 live check     | Nine list endpoints loaded; created TEST-HQ/TEST-PG branches, TEST-TPBI department, TEST-BI classification, TEST-KL state, TEST-01 district, TEST-INS insurer, TEST-HANDLER, a TAT threshold and TEST-DOC document type. Duplicate code → 409, overlapping TAT → 422, alert > max → 400; renamed and deactivated a branch; inactive branch left `/reference/master`. Branches page exercised through the UI (create, edit, deactivate); all nine pages loaded at 1440px and the branch list at 390px. Test rows removed afterwards.                                                                        |
| ADM-3 live check     | Security feed loaded (23+ rows); casefile feed loaded **558,456** rows. Casefile reference, source, actor, action and date filters verified; unknown filter → 400, malformed reference → 422; CSV export produced `audit-casefile-2026-11-26.csv`. A probe user created with an NRIC produced an audit row whose `nric_on_file` was `[redacted]` and never contained the raw value. Security/detail/export flows checked at 1440px and the list at 390px; probe user and audit rows removed afterwards.                                                                                                    |
| ADM-4 live check     | Settings groups/effective policy loaded; maintenance enabled through the form, the global and sign-in banners appeared, a non-super request returned 503 `MAINTENANCE`, super access continued, login stayed available, and disabling cleared the banner. A synthetic failed outbox row was requeued; a temp session family was revoked and its refresh failed. Email test used the log transport; storage (193,619 docs, 146 GB, 49 missing) and status endpoints loaded. All eight pages checked at 1440px with no console errors. Test users, settings, notification and audit rows removed afterwards. |
| ADM-5 live check     | Seeded batch/rows test data: manager was refused (D7), admin listed batches and rows, detail payload returned with `insured_id_no` redacted, one row approved and linked to `AA/TPBI/BI/223105/25/PG`, another rejected with a reason; a second decision returned 422 and reject without a reason returned 400. Approval/audit rows appeared; UI approve/reject and the 390px list were checked with no console errors. Test batch, rows, users and audit rows removed afterwards; the migrated 171-row batch was untouched.                                                                               |
| ADM-6 live check     | Super admin read the tenant profile; the shared footer and sign-in page showed the tenant name, note and workspace. A footer-note save updated the footer immediately and was restored. `/public/tenant` and `?slug=aasb` returned the profile; an unknown slug returned 404, a malformed slug 400, an ordinary admin 403, and sign-in with an unknown workspace 403 while the login page explained the missing workspace. Temporary super/admin probe users and their audit rows were removed; the tenant row is back to its default branding.                                                            |
| ADM-7 live check     | Created four notices through the API (everyone, manager, adjuster, scheduled) and one through the dialog. The sign-in board showed only the everyone notice; a manager's workspace feed showed the everyone and manager notices but not the adjuster one; the public payload had no author or audience. Status filtering, a foreign branch (422), an unknown tenant (404) and dialog deactivation were verified. Audit rows appeared; temporary notices, users and audit rows were removed.                                                                                                                |
| ADM-8 live check     | `pnpm test:e2e` passed 4 Playwright specs against the real API, Vue app and MySQL: super admin created a user, a bulletin and a new casefile through the UI, the audit feed showed `ADMIN_BULLETIN_CREATED`, the public board showed everyone notices only, the manager feed was role-scoped, and super-only routes returned 403 while a permissioned route returned 200. Global teardown removed every `zz_e2e_` user, `E2E ` notice, `E2E-` casefile and `E2E-HQ` branch.                                                                                                                                |
| Tests                | **412 API + 54 web + 4 Playwright**; typecheck, lint, changed-file Prettier and both production builds pass.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Next                 | P5-08 remaining: bookkeeping and the ETL line backfill. Then the upload confirmation, P5-07 (reports/print), P5-10 (notifications, including the global bell).                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### UI/UX mockups (2026-11-26)

| Piece            | Evidence                                                                                                                                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design system    | **`design.md`** — final ADJors corporate system: Paper/hairline/Ink foundation, AASB Blue/Green, text brand, shared shell, sortable queue, collapsible detail, unified dialogs and the pending-phase list. **Canonical specification.**                                                   |
| Review artifacts | **`HTML/index.html`** links the component library and the historical directions; **Design-05/ADJors is ported into `apps/web`** and `design.md` is canonical. Design 01/02 and the static Design-05 pages remain the visual record.                                                       |
| Action placement | Workflow card shows **all available transitions** (first primary, rest secondary); **Edit details** is an amber warning button in the Case Information header; **Cancel casefile** is a red danger action in its own zone, never among transitions. Menus close on Escape/outside.        |
| Final direction  | **Design 05 / ADJors:** AASB Blue `#0d4e95` and AASB Green `#069349`, text ADJors header, AASB/Merit footer, New→Closed stage track, four collapsible case cards and unified tone/wide dialogs. Ported into `apps/web`; `design.md` is canonical.                                         |
| Verification     | Rendered in the desktop and 390px mobile browser; mobile document rows stack actions below the name and the casefile table becomes one card per file; design detector leaves only the pinned Inter “overused-font” warning — no contrast, tiny-text, cramped-padding or side-tab findings |

**Final direction (2026-11-26):** use the operational colour structure of **Design 02** as the base and take selected
**Design 03/05** elements: the ADJors text brand, AASB corporate palette, New→Closed stage track, case ribbon,
collapsible detail cards and unified dialogs. It is ported into Vue; the static HTML remains the visual record and
**`design.md` is the canonical specification**.

**Brand sources:** `Resources/aasb-logo.svg` is the standalone mark used in the mockups; the new
`Resources/aasb-logo.d0bf795f.png` is the full **Associated Adjusters Sdn Bhd (Co. No: 30757-A)** lockup for report and
print headers.

### Web

| Task                  | Evidence                                                                                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-13 shell and login | Vite 8 + Vue 3.5 + Pinia 4 + TanStack Query 5; `App.vue`, `router/`, `stores/auth.ts`, `api/{client,auth}.ts`, `views/{Login,ForgotPassword,ResetPassword,Home}`, `components/{AuthLayout,BrandMark}`; 18 tests |

P3-13 verified in a real browser (headless Chromium at 1440×900 and 390×844) against the running API:

- wrong password shows one generic message; the right one lands on the shell;
- a full reload restores the session from the refresh cookie and `GET /auth/session` without a visible flash;
- sign-out returns to `/login`;
- `/forgot` answers with the neutral panel; `/reset` without a token explains that; a bogus token is rejected by the API
  and rendered as "invalid or has expired";
- the MFA branch was exercised end to end: enabling it returned ten recovery codes, signing in with only a password
  revealed the six-digit field, and the TOTP code completed the sign-in. MFA was then disabled again for the local admin.
- no console errors on either breakpoint; the table collapses to three columns on mobile.

P3-14's workflow first ran on GitHub on 2026-11-24 and is green on `main`: 14 steps in ~1m53s (typecheck, lint, format,
MySQL 8 service, migrate, seed, parity, 117 API + 22 web tests, build, artifact). Its first run failed on a real
TypeScript error — `scripts/migrate-v3/gates.ts`: block-scoped `failed` used before its declaration — which the next
commit fixed. The fragile `docker exec ${{ job.services.mysql.id }}` step that set the session time zone was removed;
`db:check` now asserts the effective offset (`TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) = 0`), which is true on the
Ubuntu runner and on both local server flavours. Branch protection is not configured yet.

### Deploy

| Task                 | Evidence                                                                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-15 deploy scripts | `deploy/{ecosystem.config.cjs,nginx/aasb-staging.conf,staging.env.example}`, `scripts/deploy/release.sh`, `docs/deployment.md`; SMTP sender behind `MailTransport` (nodemailer); 113 API + 18 web tests; workflow YAML, ecosystem and shell syntax checked |

### Phase 4 planning

| Task                   | Evidence                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration/cutover plan | `docs/migration-plan.md` — local ETL, production-dump rehearsal, UAT safety switches, cutover timeline, rollback, go/no-go; decisions 21–26                                                                                                                                                                                            |
| Production facts + UTC | V3 at `/var/www/application/aasbtech-20260808`, MySQL 8.0.46 on `+08`; V4 pins `+00:00` per connection (`db/connection.ts`); 117 API + 22 web tests                                                                                                                                                                                    |
| Phase 4 stage 1        | `scripts/migrate-v3/{config,db,helpers,reset-target,gates,run}.ts`, `steps/{reference,users,casefiles,documents,claims,settings,merimen,manifest}.ts`; 191 users, 45,626 casefiles, 125,062 assignments, 558,425 events, 193,618 documents, 43,013 claims, 2,307 monthly groups, 171 Merimen rows; all gates pass with G7 review items |

The ETL now loads every V3 slice from `v3_raw` in about 195 seconds, including the 194k-line manifest and hash file.
The manifest found **45 document keys with no file** (49 rows, all 2024–early-2025 uploads) and **2,015 files with no
document row**. The 45 are owner-approved broken links (decision 28); the orphan files are still for review. All
193,569 downloadable rows carry both size and SHA-256 (192,623 distinct keys). V4 still has no Merimen, claim-cron or
TAT code, which is why the local run is isolated: the only email path is password reset and the default transport is
`log`.

**Orphan first pass (2026-11-25, `pnpm report:orphans`).** The 2,015 are not 2,015 decisions:

| Group             | Files |   Size | Meaning                                                                              |
| ----------------- | ----: | -----: | ------------------------------------------------------------------------------------ |
| Duplicate content | 1,704 | 2.7 GB | byte-identical (same SHA-256) to a document that **is** migrated, under another name |
| Unique, ≥ 100 KB  |   263 | 361 MB | content that exists nowhere in the target — needs a decision                         |
| Unique, < 100 KB  |    47 |   3 MB | same, small                                                                          |
| Junk              |     1 |      — | `Sample-Bulk-Create.xlsx`-class test upload                                          |

The 310 unique files span 2023–2026 (180 in 2024, 84 in 2025, 40 in 2026, 5 in 2023); median 759 KB.
They carry no usable parent: the `-<n>` suffix in `file-<epoch>-<n>.ext` matches **0 of 874** casefile ids, and the
volume is flat, so a file cannot be attributed to a casefile from its name. Report:
`data/orphan-files-YYYYMMDD.csv` (gitignored).

**Decisions recorded 2026-11-25** (`pnpm decide:orphans -- --yes`): 1,704 `DUPLICATE_OF_MIGRATED`, 1 `IGNORED_JUNK`,
310 `UNATTRIBUTED`. A second run changed 0 rows. The orphan files are artefacts of the V3 upload-naming bug (timestamp
strategy), not rows lost during migration, which is why the duplicate share is so high. The 310 stay on the volume,
unimported and listed for the owner; **124 of them (211 MB) are from 2025 onward** and are the subset the client may ask
to retain. `scripts/migrate-v3/zip-orphans.sh` builds a hash-verified archive on the droplet (it must run where the
volume is mounted — this machine has only the manifest and hashes). On the droplet the script lives in
`/mnt/volume_sgp1_01/aasb` beside `docs/`:

```bash
cd /mnt/volume_sgp1_01/aasb
./zip-orphans.sh orphan-unique-files-20261125.txt orphan-unique-sha256-20261125.txt ~/orphan-archive
```

**Archive built 2026-11-25** on the droplet: `~/orphan-archive/orphan-files-20261125.tar.gz`, **342 MB**, 310 files,
`sha256sum -c` OK, `verified 310 · missing 0 · mismatch 0`. The volume was not modified. The 2025+ subset (124 files) was
**not** archived separately — rerun the same script with `orphan-2025-plus-20261125.txt` if the client asks for it.
Handover to the client is still pending.

P3-15's scripts are host-agnostic and have not been run against a real droplet yet. Checked locally: the workflow YAML
parses, `node --check deploy/ecosystem.config.cjs` passes, `bash -n scripts/deploy/release.sh` passes (Git Bash), the
SMTP/config/message-building tests pass, and the artifact is the same three `dist` folders the release script expects.
The Nginx file has not been through `nginx -t` (no Nginx on the development machine), and the first run on staging will
exercise TLS, PM2 startup, migrations and a real SMTP provider.

---

## 2. Task board (Phase 3)

| ID    | Task                                                         | Status                            |
| ----- | ------------------------------------------------------------ | --------------------------------- |
| P3-01 | Create the monorepo                                          | done                              |
| P3-02 | pnpm workspaces                                              | done                              |
| P3-03 | TypeScript base config                                       | done                              |
| P3-04 | ESLint + Prettier + import order                             | done                              |
| P3-05 | `prisma/schema.prisma`                                       | done                              |
| P3-06 | First migration                                              | done                              |
| P3-07 | Idempotent seed                                              | done                              |
| P3-08 | `packages/contracts`                                         | done                              |
| P3-09 | API skeleton                                                 | done                              |
| P3-10 | Permission middleware + scope resolver                       | done                              |
| P3-11 | Auth: signin, refresh rotation, logout, reset, optional TOTP | done                              |
| P3-12 | Worker + outbox poller + `job_run`                           | done                              |
| P3-13 | Web shell (Vite, Vue 3, Pinia, TanStack Query, login)        | done                              |
| P3-14 | CI                                                           | done                              |
| P3-15 | Staging deploy script                                        | done (scripts); first run pending |

Phase 4 stage 1 exists in `scripts/migrate-v3/`; Phase 5 is in progress (see §Phase 5). The admin dashboard has started
ahead of the original Phase 6 order (`docs/admin-dashboard-plan.md`):

| Slice | Scope                                                        | Status                            |
| ----- | ------------------------------------------------------------ | --------------------------------- |
| ADM-0 | Admin shell, nav, guards, overview, planned routes           | **Done** — no migration           |
| ADM-1 | Users & access, invites, roles, super guards, audit          | **Done** — no migration           |
| ADM-2 | Organisation + insurance master data, document types         | **Done** — adds `state.is_active` |
| ADM-3 | Global audit (security/admin + casefile tabs)                | **Done**                          |
| ADM-4 | System & operations (super): settings, email, jobs, sessions | **Done**                          |
| ADM-5 | Integrations (Merimen batches/rows)                          | **Done**                          |
| ADM-6 | Tenant profile & branding (prerequisite for a second firm)   | **Done** — two migrations         |
| ADM-7 | Bulletins + sign-in board                                    | **Done** — one migration          |
| ADM-8 | Playwright admin flow, test recipe, docs, polish             | **Done** — committed E2E          |

---

## 3. Decisions

`docs/decisions.md` holds twenty-three decisions with alternatives and reversal cost. The ones that will surprise a
reader:

1. **No CHECK constraints, no generated columns.** Enforced in Zod + services; the one-active-holder rule stays in the
   database as `UNIQUE (active_key)`.
2. **`snake_case` field names.** Prisma output _is_ the API JSON; there is no mapping layer.
3. **Actor references are not foreign keys**, so audit history survives a user hard-delete.
4. **Transfers are assignment operations, not transitions** — a transfer no longer resets the phase.
5. **Table collation is inherited**, never pinned by a migration.
6. **Migrations are authored on MySQL 8 only**; `pnpm db:migration` refuses on MariaDB.

---

## 4. Environment

|                                |                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Local DB (Docker machines)     | MySQL 8.0.46 in Docker, port 3307, database `aasbtech_app_v1`                                             |
| Local DB (portable, no Docker) | portable MySQL 8.0.46 on 3307, `lower_case_table_names=1` — `docs/dev-environment.md`                     |
| V3 production (droplet)        | `/var/www/application/aasbtech-20260808` (PM2 `aasbtech-20260808`), app user `paandian`, group `www-data` |
| V3 MySQL (droplet)             | 8.0.46, `utf8mb4_0900_ai_ci`, `lower_case_table_names=0`, session `+08`; V4 pins `+00:00` per connection  |
| V4 staging (planned)           | `/var/www/aasbtech-app-v1`, schema `v4`, API 8080, `v4.aasbtech.com`                                      |
| V3 snapshot                    | XAMPP MariaDB on 3306, database `auth_crud` (31 tables, 44,204 casefiles) — **forever read-only for V4**  |
| Parity check                   | `pnpm db:check` — version, collation, `sql_mode`, time zone, `lower_case_table_names`                     |
| Web dev                        | Vite on <http://localhost:5173>, proxying `/api`, `/healthz` and `/readyz` to the API on 8080             |
| Node                           | 22.23.4 (production runs the same)                                                                        |

### Carried data on the office PC (2026-11-25)

| File                          | What it is                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `data/v3_raw-20261125.sql`    | dump of the restored `v3_raw` snapshot, 62 MB — **the file to restore on this machine**                                          |
| `data/data-dump-20261125.sql` | the production `aasbtech` dump taken on the droplet (Linux MySQL 8.0.46), 62 MB — keep as the archival original                  |
| `data/docs-manifest.tsv.gz`   | 194k-path file manifest for G7                                                                                                   |
| `data/docs-sha256.txt`        | hashes for G7 (18 MB)                                                                                                            |
| `data/.env,copy.from.laptop`  | the laptop `.env`. **Copy it to `.env`** — it carries `JWT_SECRET` and `APP_ENCRYPTION_KEY`, without which the API will not boot |

`data/` is gitignored, and must stay that way: the dumps contain production personal data (NRIC, contacts, claim
details). Do not copy them to a shared drive or a cloud folder, and delete them from a machine once it no longer needs
them.

These are **source** data, not migrated data. The V4 target (`aasbtech_app_v1`) is rebuilt from them by the ETL in about
three minutes; it is not in `data/`.

**Rebuilt on the office PC, 2026-11-25:** Docker MySQL 8 restored from `data/v3_raw-20261125.sql` (31 tables,
45,626 casefiles), `migrate-v3:reset -- --yes` then `migrate-v3` in **79.5 s**. Final counts: 125,062 assignments,
558,425 events, 193,618 documents, 43,013 legacy claims, 2,307 claim groups, 171 Merimen rows, 3,333 migration issues.
All gates pass, including the G4 stage bijection with 0 mismatches and the money totals to 2 dp. G7 is still the review
item: 45 accepted broken links, 2,015 orphan files. Super-admin login: `m.paandian@gmail.com`.

---

## 5. Open questions (from the SRS, still owned by the project lead)

| #   | Question                                                                                             | Blocks                          |
| --- | ---------------------------------------------------------------------------------------------------- | ------------------------------- |
| Q-1 | Does a transfer after invoicing move the claim month? Assumption: no.                                | claims slice (P5-08)            |
| Q-2 | Is a volume ratio (closed ÷ received) wanted as a report?                                            | compliance design               |
| Q-3 | Should "unrated" be a visible column?                                                                | compliance design               |
| Q-4 | Keep `reference_no` nullable and unused? Recommendation: yes.                                        | already implemented as nullable |
| Q-5 | NRIC encryption at application level? `secret-box` seals TOTP now; NRIC read/write lands with P5-02. | P5-02                           |
| Q-6 | Who signs the printed acknowledgement letter and claim form?                                         | reports                         |
| Q-7 | Migration weekend date; host resize approval.                                                        | Phase 4                         |
| Q-8 | Decision on the 1,003 unmatched files.                                                               | Phase 4                         |
| Q-9 | Execute the V3 hotfix backlog or wait for V4?                                                        | operations                      |

New for the implementation: **Malay translations** (`name_ms`) for phases, roles and document types are null until the
owner signs off wording.

---

## 6. Next actions

**Agreed sequence (2026-11-28):** the admin table alignment pass, **new casefile creation, branch handoff and adjuster/clerk transfer**, P5-05 and **P5-02 NRIC reveal** are done.
**P5-08 monthly claims is in progress.** The agreed V4 flow is documented in **`docs/claims-v4.md`**: active/current
lists, a PRE-DRAFT forecast that becomes the next active claim, the configurable 1/6/9/13 calendar, section locks,
manager/payroll correction, PENDING accumulation, the RM 20,000 **Section A** minimum warning and the PDF report. The
PRE-DRAFT forecast, materialised editable Section A, full B/C editors, casefile lookup, the 1/6/9/13
calendar/stage locks, the unlock/correction loop, correction messages/email, manual holds, PENDING line transfer,
claim documents and the PDF report are live; bookkeeping is next. After P5-08, the **upload
confirmation**, **P5-07** (reports/print) and **P5-10** (notifications). Verify the first CI run with browser E2E and
enable branch protection as housekeeping, not a product slice. Deferred V4-only features stay on hold unless the owner
asks for them.

1. **The admin dashboard is complete (ADM-0 through ADM-8), including the table header/column alignment pass, and new
   casefile creation, branch handoff and adjuster/clerk transfer are live.** P5-05 detail-search/export and queue
   stats/TAT are live, P5-02 adds an audited, permission-gated NRIC reveal, and P5-08 monthly claims now has the
   PRE-DRAFT forecast, materialised editable Section A, full B/C editors, casefile lookup, Section A minimum
   warning, the 1/6/9/13 calendar/stage locks, the unlock/correction loop, correction messages, PENDING line transfer,
   claim documents and the PDF report. **`docs/claims-v4.md` is the agreed target**; implement bookkeeping next.
   Integrations, system operations, global audit, master data, user management, tenant profile, bulletins, comments/audit
   and the committed browser flow are done. The UI direction is final and ported; `design.md` is canonical.
2. **Client retention decision for the 124 unattributed files from 2025 onward** (211 MB); the other 186 are archive
   candidates. The 2,015 themselves are already decided — see §1.
3. **First CI run with browser E2E** on the next push, then branch protection with that check required.
4. **Staging/UAT** when the host and DNS exist — deploy `v4.aasbtech.com`, load a restored dump, run the UAT matrix with
   non-production jobs off and email on a test sink.
5. **G9–G13** once the casefile screens and reports exist (Phase 5).
6. **Feature parity** (Phase 5/6) before any cutover date is set.

---

## 7. How to resume

**Current state (2026-11-28):** ADM-0 through ADM-8, P5-05 Detail-Search/TAT, P5-02 NRIC reveal and the P5-08 claims
foundation are live. The claims migrations not yet on an older database are `20261128120000_claim_event` and
`20261128130000_claims_v4_foundation`; the seed adds `claim.admin.override` and now reports **39 permissions / 168
role_permissions**. `db:deploy` and `db:seed` are safe to rerun.

From a fresh pull on an existing development machine:

```bash
git pull
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:deploy                          # claim_event + claims_v4_foundation (and any earlier pending migration)
pnpm db:seed                            # 39 permissions / 168 role_permissions; claim settings use code defaults
pnpm exec prisma migrate status         # must say "Database schema is up to date"
pnpm exec playwright install chromium   # once per machine, needed for `pnpm test:e2e`

pnpm typecheck && pnpm lint && pnpm test && pnpm build

pnpm --filter @aasb/api dev      # http://localhost:8080/healthz
pnpm --filter @aasb/api worker   # outbox/email worker
pnpm --filter @aasb/web dev      # http://localhost:5173
```

The detailed laptop handoff, including what not to run, is in **§9**.

If the office database is already current, `db:deploy` reports that the schema is up to date and `db:seed` reports no
changes; rerunning them is still safe. The `.env` must point `DATABASE_URL` at the office MySQL instance and provide
`JWT_SECRET` and `APP_ENCRYPTION_KEY` before the API or worker boots.

From scratch (new machine, empty database):

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d   # or .\scripts\db\mysql-console.cmd (portable, Windows)
cp .env.example .env
pnpm db:generate && pnpm db:deploy && pnpm db:seed
pnpm db:check
pnpm exec playwright install chromium
pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e && pnpm build

# On a new machine, first restore the source snapshot (data/ is gitignored):
#   C:\mysql8\bin\mysql -h 127.0.0.1 -P 3307 -u root < data\v3_raw-20261125.sql
# and copy data\docs-manifest.tsv.gz + data\docs-sha256.txt (or re-copy from the droplet).

# Phase 4 ETL (local; destructive on the target schema only)
pnpm migrate-v3:reset -- --yes                   # drop/recreate target, seed without admin
pnpm migrate-v3                                  # v3_raw -> target (DATABASE_URL)
pnpm exec prisma migrate status                  # must say "Database schema is up to date!"

pnpm --filter @aasb/api dev                      # http://localhost:8080/healthz
pnpm --filter @aasb/api worker                   # outbox worker, separate process
pnpm --filter @aasb/web dev                      # http://localhost:5173 (proxies to 8080)
```

`.env` needs `JWT_SECRET` and `APP_ENCRYPTION_KEY` before the API or worker boots (see `.env.example` for the generation
commands). `SEED_ADMIN_EMAIL` / `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` are optional: when set, `pnpm db:seed`
creates that development account once, with the `super_admin` role. Leave them unset on anything shared.

## 8. Known gaps

- The staging scripts are written but have not run on a host; SMTP has not been exercised against a real provider.
- The UAT job switches (`jobs.email`, `jobs.tat_alerts`, `jobs.merimen`, `jobs.claims`) are specified in
  `docs/migration-plan.md` but not implemented. The claims calendar itself now runs through the worker and the claims-list
  catch-up; the remaining switches are an admin/UAT slice.
- The ETL and gates run locally. Still open: the client's retention decision on the 124 unattributed files from 2025
  onward, a fresh dump+manifest+hash at one freeze, and G9–G13 once the casefile screens and reports exist.
- Playwright is installed and the committed admin flow runs in CI (`pnpm test:e2e`). CI covers Vitest, Supertest
  (313 API + 48 web tests) and the 4 browser specs. Branch protection and required checks are still not configured, so a
  red run does not block a push.
- Password-reset, invitation and reset mail use the development log sender unless `MAIL_TRANSPORT=smtp`; staging must
  set it. Invitations are the same single-use token as a reset, so the link appears in the API log locally.
  The `Mailer` and `NotificationSender` interfaces are the seams.
- Only the email outbox runs. The scheduled jobs named in `to-be/01` (monthly claims, Merimen SFTP, retention, document
  hashing) arrive with the features that need them; each will register through the same `job_run` pattern.
- The worker heartbeat is not exposed on `/readyz` yet (P3-15), and the startup requeue assumes exactly one worker — true
  for the PM2 layout, but not if a second process is started by mistake.
- MFA can be enabled and used. ADM-1 adds a **super-admin MFA reset** (clears the secret and recovery codes, revokes
  sessions), but self-service disable or re-enrol is still missing from the account contract.
- Rate limiting is account lockout plus the in-memory public-bulletin limiter. A shared per-IP limiter needs shared state
  and belongs with staging/production hardening, not an in-memory per-process map.
- The shell has no **self-service** account pages yet: change password and MFA enrolment exist in the API but have no
  UI. Admin-side MFA reset exists (ADM-1); self-service belongs with the account screen.
- The admin dashboard is complete; there is no pending admin feature. The committed Playwright flow covers the write
  path, notice board, audit and permission boundaries, not every screen.
- Sign-in accepts an optional workspace slug (`?tenant=` or, with `VITE_TENANT_BASE_DOMAIN`, a tenant subdomain) and
  scopes the email lookup when present; without it the single active tenant remains the default. A second firm needs its
  own tenant row and slug.
- `department.code` is still the ETL's synthetic `DEPT-<id>`; the reference uses `department.name` (as V3 did). Normalise
  the code before department filters and URLs depend on it.
- Claims contracts now cover groups, lines, transitions, notes and receipts (P5-08 first slice).
- The Prisma CLI's `migrate dev` hangs after applying on this machine; `db:migration` (create-only → normalise →
  apply) and `db:deploy` both work.

---

## 9. Handoff - resume on the laptop

**Paused 2026-11-29.** Latest code commit `62e8bfb`; CI is green on `ubuntu-24.04` (the runner pin was needed because
`ubuntu-latest` moved to 26.04 and Playwright's font packages are unavailable there). The working tree has the
current-month forecast fix and the unlock/correction slice.

**State at handoff:** 412 API + 54 web + 4 Playwright tests pass; typecheck, lint, Prettier and both production builds
pass. The casefile workflow, admin ADM-0 to ADM-8, P5-05 Detail-Search/TAT, P5-02 NRIC reveal and the P5-08 claims
foundation are live. The claims module now has:

- `/claims` with **Active claims / Current month / Pending** tabs and per-tab counts.
- A PRE-DRAFT current-month forecast that is materialised automatically with processing month M+1, so it cannot be
  activated before the day-1 calendar job.
- Materialised, editable **Section A** with the eight components; it is locked after the adjuster stage.
- Full **Section B** with casefile-id lookup, report fields, manual eight amounts and a shared/double-claim link.
- Full **Section C** with fixed categories, dynamic rows and the travel advance stored negative.
- The **RM 20,000 minimum is Section A only**, shown as a warning, with the threshold in admin claim settings.
- The **1/6/9/13 calendar and stage locks**: worker + list catch-up, configurable days and an honoured `hold_until`.
- The **manager/payroll-clerk unlock and correction loop** with a configurable window, a returned stage, a resubmit
  to that stage and expiry back to the reviewer.
- **Targeted correction messages** on the claim (optional Section B/C line), queued to the bell and email outbox, plus
  **manual holds** placed or released by a reviewer.
- **PENDING line transfer**: select Section A/B lines into the active draft with lineage, target totals/minimum, and
  automatic `TRANSFERRED` when none remain. The notification rows go through `apps/api/src/notifications/queue.ts`; the
  global bell read API/UI is still P5-10.
- **Claim documents**: upload/download/soft-delete for claim proofs and optional payment proof through the shared storage
  seam, with the claim detail Documents card; documents stay out of the printed report.
- **PDF claim report**: the V3 form with stamp, Sections A/B/C, payable block, approvals and `Page X of Y`, downloadable
  from the detail screen at every status except `TRANSFERRED`.
- Section A/B/C editors visually checked at 1440px; probe group/user removed.

`docs/claims-v4.md` is the authoritative claims SRS. The next slice is **bookkeeping** and then the ETL line backfill.
After P5-08: upload confirmation, P5-07 reports/print and P5-10 notifications (including the global bell).

### Laptop database commands (run once after `git pull`)

Run from the repository root. These are additive and keep the existing V4 data. `v3_raw` is untouched.

```bash
git pull
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:deploy
pnpm db:seed
pnpm exec prisma migrate status
```

What each command does here:

| Command                           | Why it is needed                                                                                                                                                                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`  | Picks up any dependency/lockfile changes; refuses a drifting lockfile.                                                                                                                                                                                         |
| `pnpm db:generate`                | Regenerates the Prisma client after the new claims columns/tables. It does not touch data.                                                                                                                                                                     |
| `pnpm db:deploy`                  | Applies the two pending claims migrations: `20261128120000_claim_event` and `20261128130000_claims_v4_foundation`. Safe to run again.                                                                                                                          |
| `pnpm db:seed`                    | Updates the permission bundles. Expect **39 permissions / 168 role_permissions**; this is what adds `claim.admin.override`. The claim settings defaults (minimum RM 20,000, days 6/9/13, 24-hour correction) are code defaults, so no setting row is required. |
| `pnpm exec prisma migrate status` | Verifies every migration is applied. If it says pending, run `pnpm db:deploy`; if it says failed, stop and report the message - do not reset the database.                                                                                                     |
| `pnpm db:check` (optional)        | Re-checks the MySQL server settings, not the schema.                                                                                                                                                                                                           |

**Do not run** `pnpm migrate-v3:reset`, `pnpm migrate-v3`, `pnpm db:migration` or `pnpm db:migrate` on the existing
laptop database. The first two rebuild the V4 target from the V3 snapshot and destroy V4 data; the last two are
authoring commands.

If the laptop database is missing entirely, follow `docs/dev-environment.md` first (create the database, `.env`, then
the commands above). The claims backfill for migrated draft Section A is automatic on first open through
`syncSectionA`; no separate script is needed for this slice.

### Start the app

```bash
pnpm --filter @aasb/api dev       # API on 8080
pnpm --filter @aasb/api worker    # outbox/email worker, separate process
pnpm --filter @aasb/web dev       # web on 5173
```

Then sign in and open `/claims`. The Current month tab is empty until an adjuster or an admin creates the current-month
forecast; existing migrated groups appear under Active claims. The old V3 password for the local account still works.

### Verification before resuming

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
```

`pnpm test:e2e` is optional locally and needs the API, web and MySQL running. The committed E2E flow covers the admin
and casefile paths, not the claims screens yet.

### Local login

<http://localhost:5173>, `m.paandian@gmail.com` with the existing V3 password. If the ports are taken, stop the
background processes or use your own terminals. The local DB is `aasbtech_app_v1`; the source `v3_raw` is untouched.

- **Admin** appears in the top nav for this account. `/admin` opens the overview; Users & access, the master-data pages,
  Global audit, Integrations and the super-only System pages are the working modules.
- Invitations and reset links are written to the **API log** while `MAIL_TRANSPORT=log`. Open the log line to get the
  link; the API never returns it. Staging/UAT must use SMTP.
- For a throwaway UI check, create a temporary account and delete it afterwards. Do not leave a known-password account
  in the local database.

### Carry to the new machine

The repository is not enough. Copy these outside git; `data/` and `aasbtech-v3/` are gitignored:

| Item                                   | Size    | Why                                                                                         |
| -------------------------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `.env`                                 | small   | `DATABASE_URL`, `APP_ENCRYPTION_KEY`, `V3_RAW_SCHEMA`, `V3_TIME_ZONE`, `MAIL_TRANSPORT=log` |
| `data/v3_raw-20261125.sql`             | 65 MB   | Exact V3 source snapshot used by the local ETL                                              |
| `data/docs-manifest.tsv.gz`            | 2.1 MB  | File list and sizes for G7                                                                  |
| `data/docs-sha256.txt`                 | 18.9 MB | Hash fill for G7                                                                            |
| `aasbtech-v3/` (or `aasbtech-v3/srs/`) | —       | Read-only V3/SRS reference; not in git                                                      |

The full new-machine sequence (portable MySQL 8 init, restore, `.env`, ETL, verification) is in
**`docs/dev-environment.md` → “Moving to a new Windows 11 machine”**.

### Rules that must not break

- Never compare role names; check a permission.
- Never read scope, roles or user id from the query string or body.
- Refresh tokens, reset tokens and recovery codes are stored hashed, never in plaintext, and never logged.
- The refresh cookie is `httpOnly`; access tokens stay in client memory, never `localStorage`.

### Then

Finish Phase 5 parity (detail-search/export, queue stats/TAT, monthly claims, reports), then
Phase 4 close-out (orphan-file decisions, staging rehearsal, G1-G13) and cutover.
