# Next implementation backlog — 2026-11-30

**Status:** items 1-7 complete on 2026-11-30. The current baseline is green locally: 499 API + 58 web + 4 Playwright
tests, typecheck, lint and both production builds pass. This document is retained as the agreed brief for the completed
UI/feature pass. **Next:** the Merimen integration patch in `docs/archive/merimen-v4-plan.md`, then the UAT deployment.

This document is the agreed brief for the next UI/feature pass. It covers the gaps the owner identified after
P5-07: the Genuine / Suspected Fraud / Fraud case status, the profile page and avatar, the welcome/TAT summary,
My Tasks, the department/branch Listing module, the Director dashboard, and the navigation shell.

P5-09 (Merimen SFTP) and the Phase 4 close-out are separate workstreams and are **not** part of this pass. They
remain as described in `docs/progress.md`.

## Suggested order

1. ~~Casefile fraud status~~ (done 2026-11-30)
2. ~~Profile page and avatar~~ (done 2026-11-30)
3. ~~Welcome page with TAT alert/max summary~~ (done 2026-11-30)
4. ~~My Tasks~~ (done 2026-11-30)
5. ~~Listing by department/branch~~ (done 2026-11-30)
6. ~~Director dashboard (new V4 feature)~~ (done 2026-11-30)
7. ~~Navigation shell: labelled side nav + icon top bar with hover information~~ (done 2026-11-30)

The navigation shell is last so every new destination exists before the old top links are replaced. It may be
done earlier if the links are permission-hidden until their page ships.

---

## 1. Casefile fraud status — Genuine / Suspected Fraud / Fraud

### Current state

- V3 stored `casefiles.flag`: `1 = GENUINE`, `2 = SUSPECTED FRAUD`, `3 = FRAUD`.
- V3's `components/flag/flag.vue` opened **CHANGE CASE STATUS** with those three options and a **mandatory remark**.
  It updated the casefile, then posted a comment and returned to Home. `flagViewOnly.vue` showed the same three labels
  as a read-only icon/tooltip.
- V4 currently has only `casefile.is_flagged` and `casefile.flag_reason`. The migration maps any V3 flag `2`/`3` to
  `is_flagged = true` plus the text `SUSPECTED FRAUD`/`FRAUD`; V3 flag `1` is treated as not flagged and is not stored.
- **Owner confirmation 2026-11-30:** the tri-state was available in V3 but never used. There is no usable V3 flag data;
  every V3 casefile is treated as Genuine.
- The detail screen shows a generic **Flagged** pill and the migrated reason. There is no tri-state control, no
  mandatory-remark flow, and no event/audit specific to the status change.
- `CasefilePatchSchema` allows `is_flagged`/`flag_reason`, but that is an admin edit, not a proper case-status action.

### Proposed model

Add an explicit tri-state column rather than continuing to infer from text:

- `casefile.fraud_status` — `VARCHAR(24)` or Prisma enum: `GENUINE`, `SUSPECTED_FRAUD`, `FRAUD`, **default `GENUINE`**.
  Every casefile starts Genuine; users move it to suspected/fraud only through the audited action.
- Keep `is_flagged` as the list/badge convenience flag: `true` for suspected fraud and fraud, `false` for genuine.
  It is derived on write, not independently editable.
- Keep `flag_reason` only if the existing migrated text must remain; otherwise make the new status authoritative and
  retain `flag_reason` for historical/legacy text.

### Migration and backfill

- Do **not** attempt a V3 `flag` mapping: the feature was never used, and the source has no meaningful 2/3 data.
- Backfill every existing casefile to `fraud_status = 'GENUINE'`, `is_flagged = false`. This includes migrated and
  already-created V4 rows.
- New casefiles default to `GENUINE` in the create service and database default.
- If the current database contains any `is_flagged`/`flag_reason` rows from an earlier migration, list them as an
  exception report and clear them to Genuine before release; do not silently leave a mix of two models.
- A one-off script should report counts before/after and be safe to rerun.

### API and permissions

- `PATCH /api/v1/casefiles/:id/fraud-status`
  - Body: `{ status: 'GENUINE' | 'SUSPECTED_FRAUD' | 'FRAUD', remark: string }`
  - Remark is required and non-empty.
  - Permission: introduce `casefile.fraud.flag`; grant it to `admin`, `super_admin`, `manager`, `branchmanager`,
    `clerk` and `branchclerk` (clerks included per the 2026-11-30 decision). Read visibility stays with the normal
    casefile scope. Do **not** infer permission from role names.
  - Writes one `casefile_event` with code `CASEFILE_FRAUD_STATUS_CHANGED`, payload `{ from, to, remark }`, actor and
    timestamp. The remark should also be visible in the activity/comment context, but the event is the audit source.
  - Idempotent/optimistic behavior: include `expected_version` and return the new row version, consistent with casefile
    edits.
- Read surface:
  - Detail returns `fraud_status` and `fraud_status_label`.
  - List/search rows return the tri-state and the existing `is_flagged` badge.
  - Add a list filter for Genuine / Suspected Fraud / Fraud (optional if the client wants it later; the detail action is
    the priority).

### UI

- Replace the generic Flagged pill with a tri-state chip and tooltip:
  - Genuine — green shield
  - Suspected Fraud — amber shield
  - Fraud — red shield
- Add **Change case status** to the file header menu for permitted users. It opens a shared `AppDialog` with:
  - status select,
  - required remark textarea,
  - Cancel / Save,
  - clear field error when the remark is empty.
- On success, refresh the detail/activity and show a toast.
- Keep the read-only icon for users without the permission, matching V3's `flagViewOnly`.
- Add the tri-state to the queue row only if it does not compete with TAT/branch indicators; a compact shield tooltip is
  preferable to another text chip.

### Acceptance

- An authorised user can set each of the three statuses; the remark is mandatory. Clerks and branch clerks are
  authorised.
- An unauthorised casefile reader sees the status but cannot change it.
- Every change creates exactly one immutable event and is visible in the activity feed.
- The list badge and detail chip agree after refresh.
- Backfill sets every existing casefile to Genuine, new files default to Genuine, and the exception report is empty
  unless the owner explicitly reviews a row.
- Unit tests: status validation, mandatory remark, permission refusal and clerk permission, event payload/from-to.
- Route test: PATCH success and 403/422.
- Web test/E2E: detail dialog and the three read-only labels.

---

## 2. Profile page and avatar upload

### Current state

- The database already has `user.address`, `user.emergency_contact_name`, `user.emergency_contact_phone`,
  `user.photo_key`, `position`, `employee_id` and `user_code`.
- The account API has password change and MFA enrolment, but **no profile read/update or photo endpoint**.
- There is no `/profile` route, no profile cards and no avatar in the header. The header shows the username and role pill.
- The admin Users screen can edit user records, but that is not self-service.

### API

Add token-scoped account endpoints. Never accept another user id in the path or body.

- `GET /api/v1/account/profile`
  - Returns full name, username, email, phone, position, employee id, user code, address, emergency contact,
    roles, branches, departments, `photo_key`/photo URL, `nric_on_file` (never the NRIC plaintext), MFA enabled.
- `PATCH /api/v1/account/profile`
  - Self-service whitelist: `full_name`, `phone`, `address`, `emergency_contact_name`, `emergency_contact_phone`.
  - **Decision 2026-11-30:** full name is self-editable. Email, username, position, employee id and user code remain
    admin-only.
  - Email, username, position, employee id and user code stay admin-only unless the owner explicitly asks otherwise.
  - NRIC is not edited here; it remains an admin/HR field with the existing reveal audit.
- `POST /api/v1/account/photo` — multipart image, max 2 MB, server validates MIME and extension, stores by
  `profiles/{userId}/{sha256}.{ext}` in the existing storage seam, writes `photo_key`, deletes the previous key when
  replaced, and audits `PHOTO_CHANGED`.
- `DELETE /api/v1/account/photo` — removes the current photo and its stored bytes.
- `GET /api/v1/account/photo` — streams the caller's image with cache headers; the header avatar uses this or a
  public-by-token URL. No user-id parameter.
- Wire the existing password change and MFA enrolment endpoints into the page; require the current password as the API
  already does.

### UI

- New `/profile` route, available to every signed-in user.
- Layout follows the V3 card structure:
  - header: avatar, full name, position, employee id, user code;
  - personal information: full name, email, phone, address, NRIC “on file”;
  - emergency contact;
  - work information;
  - read-only role, branch and department chips;
  - change password and MFA cards/actions.
- Avatar upload in the header card with preview, replace and remove; show a disabled state while uploading.
- Header account area becomes an avatar button linking to `/profile`; show initials when no photo exists.
- Keyboard and screen-reader labels on the avatar and upload controls.

### Security and audit

- Self-service only; no target id.
- Image allowlist and size limit; reject SVG or executables.
- Delete old photo bytes on replace; do not leave orphan files.
- Audit `PROFILE_UPDATED`, `PHOTO_CHANGED`, `PASSWORD_CHANGED`.
- Never return the NRIC plaintext on this page; reuse the audited NRIC reveal only if explicitly needed.

### Acceptance

- Every user can open `/profile` and sees their own record.
- A user cannot read or update another user's profile/photo through this API.
- Photo upload/replace/remove works and the header avatar updates without a reload.
- Password change and MFA enrolment work from the page.
- Profile/photo changes appear in the audit log.
- Tests: self-scope, whitelist, 2 MB/MIME rejection, old-photo deletion, audit rows.

---

## 3. ~~Welcome page with TAT alert/max summary~~ (done 2026-11-30)

### Current state

- V4 Home (`/`) is the casefile queue with four stats cards: active, archived, TAT due today, new/pending.
- The nightly TAT digest exists behind `jobs.tat_alerts.enabled`; it queues a bell/email digest.
- V3 `/welcome` was a separate dashboard with a time-of-day greeting, **Alert Level Cases**, **Max Level Cases**,
  “No Overdue Cases”, an overdue list toggle and quick search.
- V4 has no welcome route and the stats endpoint does not expose alert-level vs max-level counts separately.

### API

- Extend `GET /api/v1/casefiles/stats` (preferred) or add `GET /api/v1/casefiles/welcome-summary`:
  - active, archived, new/pending;
  - `tat_alert` (files at/after alert but below max);
  - `tat_overdue` (at/past max);
  - total alert + overdue;
  - optional first 5–10 overdue files for the panel, or a separate bounded list call;
  - scope: the caller's normal casefile scope, so an adjuster sees their files and a manager sees the firm/tenant.
- Reuse the effective-dated TAT resolver; no second TAT implementation.
- Cache for 30–60 seconds if the query is expensive.

### UI

- New `/welcome` route with:
  - “Good morning/afternoon/evening, <name>”;
  - four or five summary cards (Active, Archived, Alert level, Max/overdue, New/pending);
  - alert/max chips and a “No overdue cases” success state;
  - an overdue list/dialog with the same file links, TAT colours and branch labels as the queue;
  - quick links to Casefiles, My Tasks, Listing, Claims, Reports.
- **Decision 2026-11-30:** `/welcome` becomes the post-login landing page. `/casefiles` remains the list route and
  `/` redirects to Welcome after sign-in.
- On login, show a TAT alert dialog in addition to the existing unread-notification bell dialog. Do not stack two
  overlays: the TAT alert opens first, then the bell popup opens after it is dismissed if unread notifications remain
  (or the bell stays as the badge/panel). Use the same once-per-session guard keyed by user, so a refresh does not
  reopen either dialog.
- The TAT dialog lists the highest-risk alert/overdue files with file links and TAT colours, plus summary counts.

### Acceptance

- Alert-level and max-level counts are separate and match the queue TAT colours for the same scope.
- Clicking an overdue file opens its detail.
- No-TAT rows are not counted as overdue.
- Scope is derived from the token, never from query parameters.
- Tests: alert/max boundary, no-TAT exclusion, branch scope, no overdue state.

---

## 4. ~~My Tasks~~ (done 2026-11-30)

### Current state

- V3 `/mytasks` showed every active file where the user is adjuster, editor or clerk, regardless of branch/department,
  with search/filter/sort and bulk **Accept** for assigned adjusters.
- V4 has no `/my-tasks` route or bulk accept. The casefile list supports filters, but “mine” is not an explicit query and
  bulk assignment acceptance is absent. The scope resolver already has an `assigned` path for assignment-based users.

### API

- Add a token-derived filter, e.g. `GET /api/v1/casefiles?mine=active`, or a dedicated
  `GET /api/v1/casefiles/my-tasks`:
  - active assignment (`ended_at IS NULL`) for the current user;
  - roles ADJUSTER / EDITOR / CLERK as appropriate;
  - only active files; exclude closed/cancelled by default;
  - no `user_id` accepted from the client.
- Support the same filters/sort/pagination as the queue, plus search by reference/vehicle.
- Bulk acceptance:
  - `POST /api/v1/casefiles/bulk-accept` with `{ ids: number[], expected_versions? }`.
  - Validate each id: file is in the right state, caller is the assigned holder, permission is present.
  - Return per-row results `{ id, ok, error? }` and partial-success semantics; never fail the whole batch silently.
  - One transition/event per accepted file; reuse the transition service, not a second state-machine path.
  - Send no email on bulk accept, matching V3 (or document a deliberate change).

### UI

- New `/my-tasks` route with the shared casefile table:
  - reference, vehicle, insurer, assignment date, days open, status, current role, TAT;
  - filters: status, insurer, department, branch, search;
  - selection checkboxes and **Accept selected** only for rows the caller can accept;
  - single **Accept** on eligible rows.
- Show a queue count badge in the navigation.
- Empty state: “No active assignments.”
- On partial failure, keep failed rows selected and show a clear per-row reason.

### Acceptance

- A user cannot see or accept another user's queue.
- Bulk accept validates each row and reports partial success.
- Accepting updates the file to the same state as the single transition and creates the same event.
- One list component is reused by Home, My Tasks and Archive where possible.

---

## 5. Listing by department or branch

**Implemented 2026-11-30.** Group counts, Department/Branch tabs, drill-down stage cards and queue query filters are live.

**Implemented 2026-11-30.** Group counts, Department/Branch tabs, drill-down stage cards and queue query filters are live; the acceptance checks below pass.

### Current state

- V3 `/listing` had two tabs, **Department** and **Branch**, each with cards showing total, active and archived counts and
  per-stage counts; drill-down screens listed the files for a department/branch and stage.
- V4 has no Listing route or grouped-count endpoint. The flat queue can filter by branch/department, but it does not
  provide the card/drill-down overview.

### API

Use one query builder with a `group_by` dimension (`department`, `branch`, `stage`) and a token-derived scope.

- `GET /api/v1/casefiles/listing?group_by=department`
- `GET /api/v1/casefiles/listing?group_by=branch`
- Each group returns: id, code/name, total, active, archived, and optional stage counts.
- Drill-down: `GET /api/v1/casefiles/listing/:dimension/:id?stage=...&page=...` or the existing list endpoint with
  explicit branch/department/stage filters.
- Path parameters must win over generic scope filters; make precedence explicit in the builder (V3 LST-06 bug).
- Cache the counts for 30–60 seconds.
- Indexes: branch/phase/work_state and department/phase/work_state are already present; verify with EXPLAIN.

### UI

- `/listing` with Department/Branch tabs; persist the selected tab per user.
- Cards show total, active, archived and a compact per-stage breakdown.
- Clicking a card opens a drill-down page with stage cards; clicking a stage opens the shared casefile table.
- Reuse the queue table and TAT colours, not a second table implementation.
- Breadcrumb: Listing / Branch / Kuala Lumpur / Closed.

### Acceptance

- Branch users see only their branch card(s); HQ users see all.
- Card counts equal the drill-down totals and the queue rows for the same filters.
- Stage drill-down has the same columns, sorting and TAT colours as Home.
- Tab persistence is keyed by user.
- Tests: group counts, scope, stage filter, empty groups, precedence.

---

## 6. ~~Director dashboard — new V4 feature~~ (done 2026-11-30)

**Implemented:** `dashboard.director.view` (director/admin/super admin), `GET /api/v1/dashboard/director`,
`/director`, eight pulse cards, invoiced MTD/YTD, branch/department/top-insurer tables, a 12-month trend and a metric
definition list. Read-only, tenant-wide, no personal data. The first slice uses one snapshot call; filters are deferred.

### Current state

V3 documented a Director role with firm-wide oversight but did **not** implement a real dashboard. V4's `director` role
has `casefile.read.all` and `report.view`. This is a new feature, not a parity port.

### Purpose

A read-only, firm-wide oversight page: how much work is open, where it is stuck, which branches/insurers are breaching
TAT, and how claims/payments are trending. No workflow actions and no personal/NRIC data.

### Permission

Add a dedicated permission, e.g. `dashboard.director.view`, granted to `director`, `admin` and `super_admin`.
Do not gate on the role name. The API must still apply tenant isolation; Director is tenant-wide, not cross-tenant.

### Metrics — proposed macro scorecard

The director view is decision-support, not operational. It should answer: how much work, where is it stuck, who is
performing, what is at risk, and what is the financial trend. Proposed first-slice measures:

**Firm pulse (cards)**

- Active files, new this month, closed this month.
- Average age of open files and average days to close.
- TAT alert count and TAT overdue count; TAT compliance %.
- Invoiced value MTD/YTD and claims paid/outstanding (if the caller has claim scope).
- Month-on-month and year-on-year deltas where a prior period exists.

**Flow and bottlenecks**

- Files by phase and by work state.
- Aging buckets by phase, with the oldest open files.
- Unassigned files (no active adjuster/clerk/editor).
- Files with no movement for X days.
- Suspected-fraud/fraud counts (once the tri-state exists).

**Branch scorecard** (one row per branch)

- Active files, closed MTD, average days to close.
- TAT compliance % and breach %; overdue count.
- WIP per adjuster; oldest open file.
- Department mix.

**Insurer scorecard**

- Open files, closures MTD, average days to close.
- TAT compliance % and breach %; overdue count.
- Top departments/classifications and trend.

**Adjuster productivity**

- Active assignments, closures MTD, average days to close.
- TAT compliance %, oldest open file, current stage mix.

**Financial**

- Invoice value MTD/YTD and average fee per closed file.
- Claim totals: submitted, paid, outstanding.
- Claim-month trend if the caller has `claim.read.all`.

**Trend**

- 12-month received / closed / TAT compliance / invoiced value; simple inline bars or a small line chart.

Start with **8 pulse cards, branch scorecard, outstanding by department, top insurers and one 12-month trend**. Add
date-range, branch and insurer filters after the first slice. Every metric must state its definition and “as at” time.

One `GET /api/v1/dashboard/director` call should return the dashboard payload; include the generated-at timestamp and
definitions. Optional date-range/insurer/branch filters later.

### UI

- `/dashboard` or `/director`, hidden unless the permission is present.
- Overview cards, one or two simple tables (branch performance, outstanding by department) and a recent-activity rail.
- Use tables and small inline bars rather than an external chart library unless the owner asks for charts.
- No action buttons that change casefiles.
- Export/print can reuse the report service later; not required for the first slice.

### Acceptance

- Director sees all branches; no other role sees the page without the permission.
- Every metric has a one-line definition and an “as at” timestamp.
- Numbers reconcile with the matching compliance/claims report for the same filters.
- No NRIC, insured contact or other personal data is exposed.

---

## 7. ~~Navigation shell — side menu + icon top bar~~ (done 2026-11-30)

**Implemented:** `AppSideNav` inside `AppShell` for every non-admin page, with permission-aware Welcome, Casefiles, My
Tasks, Listing, Search, Claims, Reports, Director and Admin links, the My Tasks badge and 236px ↔ 72px collapse. The
top bar is now an icon toolbar with hover/aria labels and active states; the avatar and name remain one `/profile` link.
Below 900px the top module icons are hidden and the side nav becomes the single primary navigation as a drawer that
closes on navigate. Admin keeps its own contextual `SideNav`.

### Current state

- The top bar has text links: Casefiles, Search, Claims, Reports and Admin, plus the notification bell, username, role
  pill and Sign out.
- The Admin area already has a collapsible side navigation; other modules have no shared side navigation.
- The owner wants Casefiles, Search, Claims and Reports in a side navigation, and the top navigation converted to icons
  with hover information.

### Proposed shell

**Primary side navigation** (labelled, icon + text, permission-aware):

- Welcome
- Casefiles
- My Tasks
- Listing
- Search
- Claims
- Reports
- Director dashboard (only with its permission)
- Admin (only with an admin permission)

Group the list visually if it becomes long (Work / Finance / Administration), but keep one navigation system.

**Top bar** becomes a compact icon toolbar for quick actions:

- Search / command/search shortcut (if not already in the side nav),
- Notifications bell,
- Profile avatar (links to `/profile`),
- Admin settings shortcut (permission-aware),
- Sign out.

Every icon gets a tooltip and an `aria-label`. Do not duplicate the primary module links in both the side and top bars
unless the owner explicitly wants a compact top mirror; duplicate active states are confusing.

**Responsive behavior**

- Desktop: side nav 236px, collapsible to a 72px icon rail (reuse the Admin SideNav pattern).
- Tablet/mobile: **one primary navigation only** — the side nav becomes a drawer; the top bar keeps brand, notification
  bell and profile avatar, not a second set of module icons.
- Keyboard: tab order, focus rings, Escape closes the mobile drawer.
- Tooltips must not be the only accessible name.
- **Decision 2026-11-30:** desktop uses the labelled side nav plus the icon top bar; mobile uses the drawer as the single
  primary navigation.

### Acceptance

- Every current destination remains reachable; no dead links.
- Permission filtering matches the API; hidden links are still protected server-side.
- Active state is correct on nested routes (`/claims/:id`, `/casefiles/:id`, `/reports/:code`).
- My Tasks and Notifications can show count badges.
- The top bar has no text module links after the change, only icons with tooltips/aria-labels.
- Visual check at 1440px and a narrow mobile width; no layout shift or clipped tooltips.

---

## Cross-cutting verification

- API unit and route tests for each new endpoint and permission.
- Web tests for the profile form, welcome summary, My Tasks selection/bulk result and Listing counts.
- Playwright: one smoke flow per new page — open, filter, drill down, and confirm scope.
- G9 golden-screen comparison for Home, My Tasks and Case Detail after the change.
- No new full-table scans in request paths without a measured index/caching plan.
- Update `docs/progress.md` and `docs/parity.md` at each slice; do not mark a slice done until its acceptance checks pass.

## Decisions confirmed 2026-11-30

- Fraud status permission includes **clerks and branch clerks**, plus admin/super admin/manager/branch manager.
- The V3 fraud feature was never used. **All V3 casefiles are Genuine**; backfill every existing casefile to
  `GENUINE`, default new files to `GENUINE`, and do not attempt a V3 `flag` data mapping.
- Full name is **self-editable**; email/username/position/employee id/user code remain admin-only.
- **Welcome is the default post-login landing page.** A TAT alert dialog opens on login as well as the bell dialog;
  sequence them so only one overlay is visible at a time.
- **Director dashboard is a macro, decision-maker view** with the proposed metrics above; the first slice is cards,
  branch scorecard, outstanding-by-department, top insurers and a 12-month trend.
- **Desktop:** labelled side nav plus an icon top bar with hover information. **Mobile:** the side drawer is the single
  primary navigation.

## Open decisions for the owner

None for this pass. The Director first-slice card/table set is built as proposed above and can be refined after UAT.
