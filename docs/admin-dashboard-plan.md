# Admin dashboard — implementation plan (v1)

**Status:** approved 2026-11-26; delivered 2026-11-27. All recommendations adopted, with **D4 changed to “yes”**:
bulletins are in scope because the sign-in page uses them. All slices ADM-0 through ADM-8 are complete.
**Scope:** the AASB tenant administration surface inside ADJors. The directors dashboard and platform-wide tenant
onboarding are separate.
**Design source:** `design.md`. Admin pages use the same `AppShell`, `SideNav`, tables, cards, `AppDialog` and field
vocabulary. No second visual language.

---

## 1. Why this is the right next slice

The admin dashboard is the test harness for the rest of the app. It lets us create and control:

- users and their roles, branches and departments;
- branches, departments, classifications, insurers, handlers, states, districts, TAT thresholds and document types;
- the audit view needed to prove every change;
- the system switches and operational views needed to test the whole service.

It also completes the last major management gap from V3. The per-file audit feed is already live; this adds the global
audit page and the maintenance modules.

---

## 2. V3 management inventory → V4 plan

### Admin-only V3 master data (now admin + super-admin in V4)

| V3 route        | V3 module                | V4 plan                                   |
| --------------- | ------------------------ | ----------------------------------------- |
| `/members`      | Users (`MemberList`)     | Users & access                            |
| `/branches`     | Branches (`BranchList`)  | Organisation → Branches                   |
| `/depts`        | Departments (`DeptList`) | Organisation → Departments                |
| `/subDepts`     | File classification      | Organisation → Classifications            |
| `/states`       | States (`StateList`)     | Organisation → States                     |
| `/districts`    | Districts (`RegionList`) | Organisation → Districts                  |
| `/inss`         | Insurers (`InsList`)     | Insurance → Insurers                      |
| `/handler`      | Claim handlers           | Insurance → Handlers                      |
| `/tatcharts`    | TAT charts               | Insurance → TAT thresholds                |
| `/bulletins`    | Bulletins                | Bulletins module + sign-in board (D4)     |
| `/merimen-data` | Merimen data             | Integrations (permission `integration.*`) |

### V3 `/management` — **Super Admin only**

The V3 Management area was hidden from everyone except `SUPER_ADMIN` and contained:

| V3 module                                     | V4 plan                                                 |
| --------------------------------------------- | ------------------------------------------------------- |
| Active Users                                  | System → Active sessions                                |
| Document Storage                              | System → Storage health                                 |
| Status Monitoring                             | System → System status                                  |
| Log Dashboard                                 | Global audit (read tier decided in D2)                  |
| Notification Center (placeholder)             | Out of admin v1; P5-10 notifications                    |
| API Keys & Integrations (placeholder)         | Integrations module; not a public API-key manager in v1 |
| App Settings (maintenance, inactivity, email) | System → Settings / Email                               |
| Claim Settings                                | System → Claim settings                                 |
| Maintenance windows / SMTP                    | System → Settings / Email                               |

V3 `/management` was super-admin-only; V4 preserves a **super-admin-only System group** with the same intent and adds the
permission guards. The top-level admin routes themselves were **ADMIN** in V3; V4 uses `admin.users` /
`admin.masterdata` / `admin.audit` / `integration.*` and the seeded `admin` role, while `super_admin` has all.

V3 AdminBoard/ManagerBoard/UserBoard were placeholder boards; they are not ported.

---

## 3. Access model

### Permissions already in V4

| Permission            | Admin | Super admin | Manager / director |
| --------------------- | :---: | :---------: | :----------------: |
| `admin.users`         |  yes  |     yes     |         no         |
| `admin.masterdata`    |  yes  |     yes     |         no         |
| `admin.audit`         |  yes  |     yes     |         no         |
| `integration.view`    |  yes  |     yes     |   no (decision)    |
| `integration.approve` |  yes  |     yes     |   no (decision)    |
| `admin.settings`      |  no   |     yes     |         no         |
| `admin.jobs`          |  no   |     yes     |         no         |

The seed already implements this: `admin` is every permission except `admin.settings` and `admin.jobs`; `super_admin`
has all. No new permission is required for v1 unless D2 separates audit export or system read.

### Rules

- **Top nav Admin** is visible only to a user with any admin permission (`admin.users`, `admin.masterdata`,
  `admin.audit`, `admin.settings`, `admin.jobs`, `integration.view` or `integration.approve`). The route and every API
  endpoint are guarded independently.
- **Super-admin-only** items are hidden from the side nav for `admin` users and return 403 from the API:
  System, Settings, Jobs, Sessions, Storage, Status, Email, Claim settings, Tenant profile, audit export/retention, and
  the super-admin role escalation control.
- There is **no manager or director admin dashboard**. Managers keep the operational casefile screens. If directors
  need a dashboard later it is a separate KPI surface, not this module.
- **Last super-admin guard:** cannot revoke/deactivate the last active `super_admin`; cannot deactivate yourself.
- Only a `super_admin` may grant or revoke the `super_admin` role. The role must be hidden from the role picker for
  admin users (V3 did this in `MemberList`).
- Role, branch, department or active-status changes **revoke the affected user's refresh-token families**, so the next
  request/session picks up the new scope. Access tokens are short-lived.
- Every admin mutation writes an `audit_event` with actor, entity, action, before/after (redacted) and request metadata.
- No hard delete of users or master data. Deactivate/soft-delete only; referenced rows stay resolvable.

---

## 4. Information architecture

```text
ADMIN (/admin)
├─ Overview                       admin.*
├─ Users & access                admin.users
│  ├─ Users
│  └─ Roles (read-only bundles)
├─ Organisation                  admin.masterdata
│  ├─ Branches
│  ├─ Departments
│  ├─ File classifications
│  ├─ States
│  └─ Districts
├─ Insurance                     admin.masterdata
│  ├─ Insurers
│  ├─ Handlers
│  └─ TAT thresholds
├─ Documents                     admin.masterdata
│  └─ Document types
├─ Oversight
│  ├─ Global audit               admin.audit
│  ├─ Integrations               integration.*
│  └─ Bulletins                  admin.masterdata
└─ System                        SUPER ADMIN ONLY
   ├─ Settings
   ├─ Email
   ├─ Claim settings
   ├─ Maintenance
   ├─ Jobs & outbox
   ├─ Active sessions
   ├─ Storage health
   └─ System status
```

- Top nav: `Casefiles · Admin`; `Admin` active under `/admin/*`.
- `AdminLayout` uses `AppShell` with the `sidenav` slot and a nested `RouterView`. The side nav is permission-filtered;
  System has a super-admin lock marker and a “Super admin” pill in the page head.
- The admin overview is not the directors dashboard. It shows real administrative/system counts and quick links, not
  operational queue cards. The four queue cards remain on Casefiles Home.

---

## 5. Module specifications

### 5.1 Overview

- Counts: active/total users, branches, departments, insurers, active/archived casefiles, pending integration rows,
  failed jobs in the last 24h, documents missing bytes.
- Quick links to the modules the caller may open.
- System strip: API/DB ready, worker last run, current release, outbox pending.
- One `GET /admin/overview` aggregate call in parallel with the page; real data only.

### 5.2 Users & access (`admin.users`)

**List** — search, filter by role/branch/department/active, sort and pager (25/50/100). Columns: username, full name,
email, roles, branches, departments, active, MFA, last seen. Row opens a detail/edit dialog.

**Create**

- Account: username, full name, email, phone, position, employee id, optional NRIC (write-only, sealed).
- Access: roles (super-admin role hidden unless caller is super-admin).
- Scope: branches and departments (multi-select); branch-scoped roles need a branch.
- No password field. Create sends an **invite/reset link** using the existing single-use password-reset token and mailer;
  the user sets their own password. The link is never returned in the API response.
- Write `ADMIN_USER_CREATED`; invitation is `ADMIN_USER_INVITED`.

**Edit**

- Account fields; roles; branches; departments; active. No password or MFA secret edit.
- Role/scope/status changes revoke the user's refresh-token families and write `ADMIN_USER_UPDATED` with the changed
  fields (redacted).
- Actions: resend invite, send password reset, deactivate/reactivate.
- MFA reset (clear TOTP and recovery codes) is **super-admin only** and audited.
- Guards: last active super-admin; self-deactivation; self-removal of the last super-admin role.

**Roles**

- Read-only list of the 12 seeded role bundles and their permissions. No custom role editor in v1. The role picker in
  the user form is the assignment surface. `super_admin` is visible only to a super-admin.

**API:** `GET/POST /admin/users`, `GET/PATCH /admin/users/:id`, `POST /admin/users/:id/invite`,
`POST /admin/users/:id/reset-password`, `POST /admin/users/:id/mfa-reset`, `PATCH /admin/users/:id/status`,
`GET /admin/roles`.

### 5.3 Organisation (`admin.masterdata`)

**Branches** — code, name, active; users, casefiles and assignments show usage. Create/edit; deactivate. Cannot delete a
referenced branch. Code unique per tenant.

**Departments** — code, name, description, active; parent of classifications, handlers and user departments; deactivate.

**File classifications** — department, code, description, active; code unique within the department; used by casefiles
and TAT thresholds; deactivate.

**States** — code, name, active; parent of districts. V4 currently lacks `state.is_active`; add it in the same migration
as the admin master-data work.

**Districts** — state, code, name, active; code unique within the state; deactivate.

All codes are immutable once referenced? Codes may be corrected; the reference string uses the department name and
classification code. Warn that changing a code/name changes new references and is audited. Existing references are
stored only as the derived string on screen; there is no snapshot — call this out on edit.

### 5.4 Insurance (`admin.masterdata`)

**Insurers** — code, name, former name, address lines, active; parent of handlers and TAT thresholds; deactivate.

**Handlers** — insurer, optional department, name, office phone, mobile, email, active; used by casefiles; deactivate.

**TAT thresholds** — insurer × file classification, `alert_days`, `max_days`, `effective_from`, `effective_to`, active.

- `alert_days <= max_days`.
- No overlapping effective ranges for the same insurer × classification; one current row.
- Effective-dated history; deactivation is a closed `effective_to`.
- This module is the data source the deferred Home TAT card needs (P5-05); the card itself stays deferred.

### 5.5 Documents (`admin.masterdata`)

**Document types** — code, `name_en`, `name_ms`, active; used by the upload dialog; deactivate. No hard delete.

### 5.6 Global audit (`admin.audit`)

- Two tabs:
  - **Security & administration** — `audit_event` (auth and admin mutations).
  - **Casefile events** — `casefile_event` (the same feed as the per-file activity, across files).
- Filters: date/time range, actor, action/event code, entity type/id, casefile reference, source (API/MIGRATION/SYSTEM).
- Columns: occurred at, actor, action, entity, summary, source; row detail shows before/after for admin events and the
  payload for casefile events.
- Redaction: never render passwords, MFA secrets, NRIC ciphertext, SMTP credentials or tokens. The API redacts before
  serialising.
- Pagination and server-side filters; export (CSV) and retention are **super-admin only** (D2).
- No edit/delete of audit rows.
- The per-file “View all” dialog remains the casefile shortcut; this page is the cross-file view.

### 5.7 Integrations (`integration.view` / `integration.approve`)

- Batches: source, file name, received, row count, status, error.
- Rows: external case id, claim number, status, casefile link; detail payload.
- Approve/reject pending rows with a comment; write `audit_event`; respect `integration.approve`.
- V3 Merimen access was broader than admin; D7 keeps this module to admin and super. The seed removes the V3 clerk and
  manager grants.
- No API-key manager in v1; the V3 “API Keys & Integrations” module was a placeholder.

### 5.8 System — **super-admin only**

**Settings** — typed registry, not arbitrary keys. Suggested v1 keys:

- `maintenance.enabled`, `maintenance.message`, `maintenance.starts_at`, `maintenance.ends_at`;
- `security.session_minutes`, `security.inactivity_minutes`;
- `email.from_name`, `email.from_address`, `email.test_recipient`;
- `claims.manager_review_days`, `claims.payroll_review_days` (map exact V3 claim settings before implementation);
- `notifications.enabled` (future).
  Form validation, save, audit; no secrets in the setting value unless encrypted.

**Email** — show the active transport (`log`/SMTP), sender, and a “Send test email” action. SMTP credentials remain
environment/deployment secrets (D6); do not copy them into a plain `setting` row.

**Claim settings** — the V3 ManagementClaimSettings timing/behaviour parameters, mapped to the typed settings registry.

**Maintenance** — toggle maintenance, message and window; a global app guard/banner; login and the public status page
stay available. If the V3 public status page is wanted, add it as a small sibling route.

**Jobs & outbox** — `job_run` list (code, status, started/finished, stats, error), retry failed outbox rows, and the
outbox queued count. No arbitrary cron editor; job definitions remain code/config.

**Active sessions** — refresh-token families by user, user agent, IP, created/expiry; revoke a family. `last_seen_at`
and MFA status help support.

**Storage health** — document counts by section/type, total size, missing-bytes rows, duplicate hashes (read-only).
No destructive storage operation in v1.

**System status** — `/healthz` and `/readyz`, DB check, worker last run, outbox backlog, release/version, uptime.

### 5.9 Tenant profile & branding (super-admin; decision D5) — delivered

The product brand is ADJors; the tenant is the firm that owns the workspace. ADM-6 added:

- tenant columns for legal name, short name, workspace slug, footer note and logo URL (`logo_url` is an absolute URL in
  v1; the bundled AASB mark is the fallback);
- tenant context in `SessionUser`, so the signed-in shell and footer read the profile without another request, plus
  `GET /public/tenant[?slug=]` for the sign-in and password pages;
- a workspace slug in sign-in and forgot-password. The web resolves an explicit `?tenant=` or, when
  `VITE_TENANT_BASE_DOMAIN` names the firm's domain, the first label of a tenant subdomain (reserved labels such as
  `v4`, `www`, `app`, `api`, `staging` and `uat` are ignored). It sends `tenant_slug`; the auth service scopes the email
  lookup to that active tenant. Without a slug the single active tenant remains the default, so existing links and AASB
  keep working;
- `/admin/tenant` read/update (super-only, `admin.settings`), a live footer preview, and `ADMIN_TENANT_UPDATED` audit
  rows. No tenant is ever deleted.

The slug is unique; changing it changes the workspace identifier used in sign-in links. This is the prerequisite for a
second firm, not a cosmetic extra.

### 5.10 Bulletins (`admin.masterdata`) — delivered

The sign-in page and workspace now read tenant notices from the `bulletin` table:

- `id`, `tenant_id`, `title`, `body`, `severity` (`info` / `warning` / `critical`), `audience_roles`,
  `audience_branch_ids`, `starts_at`, `expires_at`, `is_active`, `created_by`, timestamps. Empty audience arrays mean
  everyone.
- `GET /admin/bulletins`: paged, newest update first, with status (`ACTIVE` / `SCHEDULED` / `EXPIRED` / `INACTIVE`),
  severity and free-text filters. `GET /admin/bulletins/reference` supplies the role and branch pickers.
- `POST /admin/bulletins` and `PATCH /admin/bulletins/:id`: create/edit, explicit start and expiry, activate/deactivate.
  No delete route exists. Window order is checked, audience roles and branches must belong to the tenant, and every
  mutation writes `ADMIN_BULLETIN_CREATED` / `_UPDATED` / `_ACTIVATED` / `_DEACTIVATED`.
- **Public read:** `GET /public/bulletins?tenant=<slug>` returns only active, in-window notices whose audience is empty.
  It is cached for 60 seconds and rate-limited per address; it exposes only `id`, title, body, severity and the window,
  never the author or audience rules. The sign-in page renders it as a quiet board under the form.
- **Workspace read:** `GET /bulletins` returns the active, in-window feed after applying the caller's roles and branch
  ids. The shell shows the first three above the page. The notification bell (P5-10) remains separate.
- The board has one accent per severity and never blocks sign-in with a modal.

---

## 6. API, contracts and data work

### API

A new `/api/v1/admin/*` router scoped by tenant and permission:

```text
GET    /admin/overview
GET    /admin/users                GET/POST /admin/users
GET/PATCH /admin/users/:id         POST /admin/users/:id/invite
POST   /admin/users/:id/reset-password
POST   /admin/users/:id/mfa-reset  PATCH /admin/users/:id/status
GET    /admin/roles
GET    /admin/bulletins            POST /admin/bulletins
GET/PATCH /admin/bulletins/:id     (deactivate via PATCH, no delete)
GET    /public/bulletins           (anonymous, active window + audience only)
GET    /admin/master/:entity       POST /admin/master/:entity
GET/PATCH /admin/master/:entity/:id
GET    /admin/audit                 (filters, page)
GET    /admin/audit/export          (super)
GET    /admin/settings              PATCH /admin/settings
POST   /admin/email/test
GET    /admin/jobs                  POST /admin/jobs/:id/retry
GET    /admin/sessions              DELETE /admin/sessions/:familyId
GET    /admin/storage
GET    /admin/status
GET    /admin/integration/batches   GET /admin/integration/rows/:id
POST   /admin/integration/rows/:id/approve|reject
GET    /admin/tenant                PATCH /admin/tenant
GET    /public/tenant[?slug=]      (anonymous branding for sign-in and footer)
```

- `admin.master/:entity` is a constrained enum (branch, department, classification, state, district, insurer, handler,
  tat-threshold, document-type), not a free-form table name.
- Page query: `page`, `page_size`, `sort`, search and module filters. Strict Zod schemas; unknown filters 400.
- Errors use the existing envelope. Mutations use the request id for audit correlation.
- Every mutation calls one audit helper; no admin service writes without it.
- Permission middleware per route; super-only routes additionally assert super_admin where the permission alone is not
  the intended boundary (super-role assignment, audit export, tenant profile).

### Contracts

Add DTOs and request schemas for each module (list/detail/patch/create/status). Use the existing patterns: ids as
numbers, dates as ISO/business dates, money as strings, page meta. No Prisma objects cross the API.

### Data model changes

- Add `State.is_active` (and a migration) for consistent deactivation. `FileClassification`, `District`, `Handler`,
  `DocumentType` already have `is_active`; Branch/Department/Insurer have `is_active` and `deleted_at`.
- Prefer `is_active` deactivation over hard delete; do not add `deleted_at` everywhere unless the module explicitly
  needs restore.
- No new table for users, roles, branches, departments, classifications, states, districts, insurers, handlers, TAT or
  document types.
- User invites reuse `password_reset_token`; no password field in the admin API.
- Tenant branding uses tenant columns (D5 resolved in ADM-6).
- Bulletins use the `bulletin` table described in §5.10; no other new table.
- Audit redaction is a service/contract rule; the `AuditEvent` model already carries before/after JSON.

### Reference cache and scope

- After master-data mutations, invalidate the client reference cache (`reference/master`, branches, assignees) and the
  list/detail queries where relevant.
- Role/branch/department changes must revoke the user's sessions; the next sign-in gets new scope.
- The admin dashboard is tenant-scoped; no cross-tenant queries. A platform super-admin across firms is out of scope.

---

## 7. UX and design rules

- `AdminLayout` uses `AppShell` with the `sidenav` slot; the top nav `Admin` is active. No new shell.
- Side nav groups: Overview, Users & access, Organisation, Insurance, Documents, Audit, Integrations, System. Super-only
  items use a lock marker and a “Super admin” page-head pill.
- Tables reuse the casefile-list vocabulary: hairline tables, server-side sort, pager, search, mobile cards. Static
  columns are not acceptable for admin data.
- Forms use the existing `.field`, `.field-label`, `.input` and `AppDialog` shell. Create/edit dialogs use the
  `warning` tone for edit, `info` for master data, `danger` for deactivate/revoke; destructive actions require a
  confirmation.
- Empty, loading, error and busy states on every list; no blank admin page.
- Audit rows are read-only; no inline edit. Before/after diff is shown in a monospace detail block with redaction.
- The admin plan does not introduce another visual language. Add the admin section to `design.md` in ADM-0.

---

## 8. Delivery slices

| ID    | Slice                                | Size | Depends on | Outcome                                                                                            |
| ----- | ------------------------------------ | ---- | ---------- | -------------------------------------------------------------------------------------------------- |
| ADM-0 | Foundation                           | S    | —          | `AdminLayout`, top nav, side nav, route/permission guards, overview shell, design.md               |
| ADM-1 | Users & access                       | L    | ADM-0      | User list/detail, create/invite, edit roles/branches/departments, deactivate, super guards, audit  |
| ADM-2 | Organisation & insurance master data | L    | ADM-0      | Branches, departments, classifications, states, districts, insurers, handlers, TAT, document types |
| ADM-3 | Global audit                         | M    | ADM-0      | Security/admin + casefile tabs, filters, detail, redaction, super export                           |
| ADM-4 | System & operations (super)          | L    | ADM-0/1    | Settings, email, claims, maintenance, jobs, sessions, storage, status                              |
| ADM-5 | Integrations                         | M    | ADM-0      | Merimen batches/rows, approve/reject, audit                                                        |
| ADM-6 | Tenant profile & branding            | M    | ADM-0      | Tenant name/logo/footer, session tenant context; prerequisite for a second firm                    |
| ADM-7 | Bulletins (D4)                       | M    | ADM-0      | Bulletin model, admin CRUD, in-workspace feed and the sign-in board                                |
| ADM-8 | E2E, test recipe, docs, polish       | M    | ADM-1..7   | Playwright flows, test-data recipe, progress/parity/design.md final                                |

**Recommended order:** ADM-0 → ADM-1 / ADM-2 (the test-enablement pair; ADM-1 can start on existing reference data) →
ADM-3 → ADM-4 → ADM-5 → ADM-6 → ADM-7 → ADM-8. All slices are delivered; ADM-8 committed the browser flow and polish.

### Acceptance criteria by slice

- **ADM-0:** Admin nav hidden for non-admin; `/admin` 403/redirect for non-admin; side nav filters by permission; System
  hidden for admin; super page marker; mobile side nav; typecheck/lint/build.
- **ADM-1:** Create a user with role/branch/department; invite link only in mail/log; login shows the scoped casefiles;
  edit roles changes scope after re-login; deactivation blocks login and revokes sessions; super role invisible to
  admin; last-super/self guards; audit rows; API and route tests.
- **ADM-2:** CRUD each entity; unique codes; inactive entities disappear from selectors but existing casefiles resolve;
  TAT overlap rejected; audit rows; reference cache refresh; tests.
- **ADM-3:** Filter by actor/action/date/entity/casefile; pagination; before/after redacted; casefile events visible;
  super export; no mutation; tests.
- **ADM-4:** Settings validate/save/audit; maintenance toggle; test email; claim settings; job runs visible/retry;
  sessions revoked; storage/status read; every route super-only; tests.
- **ADM-5:** Batch/row list; approve/reject pending row with comment; casefile link; audit; tests.
- **ADM-6 (delivered):** Tenant profile saves; footer reflects it; session/tenant context; login remains correct; tests.
- **ADM-7 (delivered):** Create, edit, deactivate and expire a bulletin; the sign-in page shows only active in-window items
  for an anonymous audience; a role/branch-scoped bulletin reaches only its audience; no author or targeting rules leak
  on the public read; audit rows; tests.
- **ADM-8 (delivered):** Playwright: admin creates test data → user signs in → scope check → audit check → super-only 403
  → the sign-in board shows a published bulletin. Full suite green.

---

## 9. Test-data recipe (for testing the whole app)

1. **Organisation:** create `TEST-HQ`, `TEST-PG` branches; `TEST-TPBI` department; `TEST-BI` classification; `TEST-KL`
   state and `TEST-01` district.
2. **Insurance:** create `TEST-INS` insurer; `TEST-HANDLER`; a TAT threshold for TEST-INS × TEST-BI; a TEST document
   type.
3. **Users:** create one user per role with a branch/department: admin, manager, branch manager, adjuster, editor, clerk,
   branch clerk, director, account, payroll. Invite them; set passwords through the emailed/logged link.
4. **Verify by login:** as each user, check the nav (Admin visible only for admin/super), System hidden for admin,
   casefile scope by branch/assignment, comments and activity, and the admin pages 403 for non-admin.
5. **Audit:** confirm every step above appears in Security & administration; confirm casefile edits/comments appear in
   Casefile events; confirm super export.
6. **Super-only:** as admin, confirm Settings/Jobs/Sessions/Storage/Status are 403 and hidden; as super, confirm they
   load, toggle a setting, test email, revoke a session and retry a failed job.
7. **Cleanup:** deactivate TEST users and master data; never hard-delete referenced rows. The local target remains
   disposable.

**Committed automation (ADM-8):** `e2e/admin-dashboard.spec.ts` runs against the real API and web app with
`pnpm test:e2e`. `scripts/e2e/fixtures.ts seed|cleanup` creates and removes disposable `zz_e2e_*` users, the `E2E-HQ`
branch and `E2E ` notices; Playwright's global setup/teardown calls it automatically. CI installs Chromium and runs the
flow after migrations, seed and the unit/API suites.

---

## 10. Decisions (adopted 2026-11-26)

All recommendations adopted; D4 changed to “keep bulletins”. The table records the decision and the one deviation.

| ID  | Decision                                                                                                                                                                 | Recommendation                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Exact super-admin-only set: Settings, Email, Claim settings, Maintenance, Jobs, Sessions, Storage, Status, Tenant profile, audit export/retention, super-role assignment | Adopt this set; it preserves the V3 `/management` tier                                                                                                      |
| D2  | Global audit read: admin + super, or super only?                                                                                                                         | Read for `admin.audit` (admin + super); export/retention super only                                                                                         |
| D3  | User lifecycle: invite/reset link vs admin-set temporary password; hard delete vs deactivate                                                                             | Invite/reset link; deactivate only; last-super/self guards                                                                                                  |
| D4  | Bulletins: keep V3 announcement board or omit?                                                                                                                           | **Adopted: keep.** Delivered as ADM-7; the sign-in page shows tenant-wide notices. `bulletin` table, admin CRUD, workspace feed and a public in-window read |
| D5  | Tenant profile/branding and multi-tenant login: now, or after AASB testing?                                                                                              | Delivered as ADM-6 on tenant columns, session tenant context, and an explicit `?tenant=` or subdomain slug in sign-in; mandatory before a second firm       |
| D6  | SMTP/secrets: environment/secret manager vs encrypted `setting` row                                                                                                      | Keep secrets in environment/deployment; admin sees transport/sender and sends tests                                                                         |
| D7  | Integrations/Merimen access: admin + super, or the broader V3 roles?                                                                                                     | Admin + super only; enforced in ADM-5 (seed removes the clerk/manager grants)                                                                               |
| D8  | Maintenance mode: include in ADM-4 or defer?                                                                                                                             | Include a minimal toggle/banner in ADM-4; public status page only if requested                                                                              |
| D9  | State `is_active` migration and master-data deactivation semantics                                                                                                       | Add `state.is_active`; deactivate, never hard-delete referenced rows                                                                                        |
| D10 | Queue/TAT cards: stay deferred?                                                                                                                                          | Yes; the TAT-threshold admin module feeds them later; the four cards remain on Casefiles Home                                                               |

---

## 11. Out of scope for this plan

- The directors dashboard / firm-wide KPI surface.
- Reports, monthly claims and payment receipts.
- Notification center, notification bell and digest email (P5-10).
- Casefile creation/lifecycle and upload-confirmation enhancement.
- P5-02 NRIC decrypt view; the admin user form writes/seals NRIC but never displays the number.
- Queue/TAT cards on Home (P5-05); TAT threshold maintenance is in scope.
- Platform-level tenant onboarding, billing and cross-tenant super-admin.
- Public API keys and the V3 placeholder API-key manager.
- Public status page unless D8 asks for it.
- The notification bell and digest (P5-10); bulletins are not notifications and do not share that queue.

---

## 12. Files this plan touches when implemented

- `apps/api/src/admin/*` and `apps/api/src/app.ts`
- `packages/contracts/src/admin*.ts`
- `prisma/schema.prisma` (+ `state.is_active` migration)
- `apps/web/src/views/admin/*`, `apps/web/src/components/admin/*`, `apps/web/src/api/admin.ts`
- `apps/web/src/router/index.ts`, `AppHeader.vue`, `AdminLayout.vue`
- `design.md` (admin section), `docs/progress.md`, `docs/parity.md`
- `apps/api/src/**/*.test.ts`, `apps/web/src/**/*.test.ts`, `e2e/**/*.spec.ts`, `playwright.config.ts`

---

## 13. Implementation log

### ADM-0 — foundation (done 2026-11-26)

- `AdminLayout` uses `AppShell` + grouped `SideNav`; the side nav filters by permission and marks System with a
  “Super” lock.
- `/admin` route branch with `adminArea` meta and per-module `permission` meta; the router guard checks both, and the
  API independently checks the same permissions.
- Top nav gains **Admin** only for a user with any admin permission.
- Overview reads one `GET /admin/overview` aggregate: real user/branch/department/insurer/casefile/integration/job/
  document counts and the worker’s last run. No sample numbers.
- Every planned module has a named route, guard and side-nav entry backed by `AdminPlannedView`; nothing pretends to be
  built.
- Below 900px the nav is a closed **Admin menu** disclosure, so twenty-four links do not push the page down; on desktop
  the tree scrolls inside the sticky rail.
- `design.md` §4.4 and §11 record the shell, the guard rule and the super-admin tier.
- **Layout pass (2026-11-26):** the desktop rail folds to a 72px icon rail and lands expanded on the overview with every
  group closed; each group is a collapsible, tone-coded card. `AdminPanel` now gives every admin card the same tinted
  header as `AppDialog`; the user dialog carries a subtitle and tone-matched form sections.

### ADM-1 — users & access (done 2026-11-26)

- `GET/POST /admin/users`, `GET/PATCH /admin/users/:id`, `PATCH /admin/users/:id/status`,
  `POST /admin/users/:id/invite|reset-password`, `POST /admin/users/:id/mfa-reset`,
  `GET /admin/users/reference`, `GET /admin/roles`.
- Create takes no password: a random unusable hash is stored and the existing single-use reset token becomes the invite.
  The link is mailed, never returned. The response says whether the mail was sent.
- Edit covers account fields, roles, branches, departments and a write-only NRIC; clearing is explicit.
- Scope, role or active-status changes revoke the user’s refresh-token families, so the next request sees the new
  scope. Every mutation writes `audit_event` with redacted before/after.
- Guards: super-role grant/removal only by a super administrator; a non-super cannot manage a super; no self-
  deactivation; at least one active super administrator must remain; branch-scoped roles need a branch.
- MFA reset is super-only, clears the secret and recovery codes, and revokes sessions.
- UI: search, role/status filters, server sort, pager, mobile cards, create/edit `AppDialog`, page banner, inline
  deactivate and MFA confirmations. Roles page is read-only.

### ADM-2 — organisation & insurance master data (done 2026-11-26)

- `GET /admin/master/:entity` (list), `GET/PATCH /admin/master/:entity/:id`, `POST /admin/master/:entity`,
  `GET /admin/master/reference`; the entity is a constrained enum of nine values, never a table name.
- Covers branches, departments, file classifications, states, districts, insurers, handlers, TAT thresholds and document
  types. `state.is_active` was added in the same migration; all other models already carried it.
- Codes are trimmed, upper-cased and unique within their scope (tenant, or department/state + code). Duplicate codes
  answer `409 DUPLICATE`.
- Deactivate/reactivate writes `ADMIN_MASTER_DEACTIVATED` / `ADMIN_MASTER_REACTIVATED`; every edit writes
  `ADMIN_MASTER_UPDATED` with redacted before/after. No delete route exists.
- TAT thresholds are effective-dated. `PATCH { is_active: false }` closes `effective_to`; reopening clears it. Overlapping
  windows for the same insurer × classification answer `422 BUSINESS_RULE_VIOLATION`, and `alert_days > max_days` fails
  validation.
- Inactive rows leave `/reference/master`, `/reference/branches` and the document-type picker; existing casefiles keep
  resolving their stored ids and derived references.
- UI: one `AdminMasterView` and one config file (`lib/adminMaster.ts`) drive the nine screens; filter bar, server sort,
  pager, mobile cards, usage counts, wide `AppDialog` with tone-matched sections, inline deactivate confirmation.

### ADM-3 — global audit (done 2026-11-27)

- `GET /admin/audit` with `tab=security|casefile`, page/page_size, newest/oldest, KL date range, actor, action/event
  code, entity type/id, casefile id or AASB reference and source filters.
- `GET /admin/audit/export` returns UTF-8 CSV with the latest 10,000 rows matching the same filters; only a super
  administrator may call it. Reads are tenant-scoped and read-only; there is no mutation route.
- Security rows resolve actor names and return redacted `before`/`after`; casefile rows resolve actor names and the AASB
  reference and return the redacted payload. Redaction removes passwords, secrets, tokens, NRIC values and credentials
  before serialising.
- The casefile tab reuses the per-file event vocabulary; the existing View all dialog remains the per-file shortcut.
- UI: one `AdminAuditView` with a segmented tab control, filter toolbar, server-sorted table, mobile cards, pager and row
  detail `AppDialog`. Export is offered only to a super administrator.

### ADM-4 — system & operations (done 2026-11-27)

- `GET/PATCH /admin/settings`, `GET /admin/email`, `POST /admin/email/test`, `GET /admin/jobs`,
  `POST /admin/jobs/outbox/:id/retry`, `GET /admin/sessions`, `DELETE /admin/sessions/:familyId`,
  `GET /admin/storage`, `GET /admin/status`, plus the public `GET /public/maintenance`.
- Every system route requires both its permission (`admin.settings` / `admin.jobs`) and the `super_admin` role. The
  public maintenance read is the only unauthenticated endpoint.
- **Settings deviation:** the typed registry covers `maintenance.*`, `email.test_recipient`, `claims.*` and
  `notifications.enabled`. Session and mail-transport policy are shown read-only from the deployment environment (D6);
  `email.from_name/address` are not copied into a setting. Claim review days default to 3 and 4, mapping the V3 cadence
  (adjuster lock day 6 → manager approval day 9 → payroll approval day 13).
- Maintenance is one switch, message and optional UTC window. While active it blocks feature routes for non-super users
  with a `503 MAINTENANCE` envelope, while sign-in, refresh, reset and the public banner stay available. Super
  administrators pass through to turn it off. The web shows the banner on both the sign-in page and the signed-in shell.
- Email test uses the deployment transport (log or SMTP) and never returns credentials. Jobs shows `job_run` history with
  stats/error, outbox totals, and requeues a failed email. Sessions lists active refresh-token families and revokes one.
  Storage and status are read-only aggregates.
- UI: eight `Admin*View` pages reuse `AdminPanel`, the admin table/field vocabulary and `AppDialog`; the settings pages
  share one `AdminSettingsGroup` form.

### ADM-5 — integrations (done 2026-11-27)

- `GET /admin/integration/batches`, `GET /admin/integration/rows`, `GET /admin/integration/rows/:id`,
  `POST /admin/integration/rows/:id/approve|reject`. Read requires `integration.view`; decisions require
  `integration.approve`.
- `integration_row` gained `review_comment` and `reviewed_by`; `processed_at` is the review instant. The seed removes
  `integration.view`/`integration.approve` from clerk, branch clerk, manager and branch manager, enforcing D7: admin and
  super only.
- Batch list shows source/file/received/row count/status/error. Row list adds status/search/batch filters and a tenant
  summary. Detail returns the payload with `insured_id_no` (and any `*_id_no`/secret/token key) redacted.
- Approve accepts an optional comment and links exactly one casefile by trimmed claim number; two matches stay unlinked
  because the link would be ambiguous. It never creates a casefile. Reject requires a reason and clears any link. Both
  write `INTEGRATION_ROW_APPROVED` / `INTEGRATION_ROW_REJECTED` with before/after.
- UI: one `AdminIntegrationsView` with batch selection, row filters, pager, redacted payload detail and approve/reject
  dialogs. No batch or row is hard-deleted.

### ADM-8 - browser flow and polish (done 2026-11-27)

- `playwright.config.ts` starts/reuses the API and Vite dev server, seeds fixtures through global setup and cleans up in
  global teardown. Locally it reuses running servers; CI starts both.
- `scripts/e2e/fixtures.ts` creates `zz_e2e_super`, `zz_e2e_admin`, `zz_e2e_manager`, the dedicated `E2E-HQ` branch and
  three notices (everyone / manager / adjuster). Cleanup removes them, their tokens, roles, branch links, notices,
  `E2E-` casefiles, casefile events and audit rows.
- `e2e/admin-dashboard.spec.ts` covers: super admin creates a user and notice; the audit feed shows the notice create;
  the public board shows only tenant-wide notices; a manager gets the role-scoped workspace feed and no Admin nav; a
  manager and an ordinary admin are refused a super-only endpoint; the ordinary admin can still list users; and a super
  admin registers a new casefile from the queue and lands on its detail with the `File registered` event.
- CI installs Chromium, runs `pnpm test:e2e` after the unit/API suites and uploads the Playwright report on failure.
- README, design, progress and parity updated; no pending admin feature remains.

### Verification (ADM-0/ADM-1/ADM-2/ADM-3/ADM-4/ADM-5/ADM-6/ADM-7/ADM-8)

- 301 API + 48 web tests, plus 3 committed Playwright tests; root typecheck, lint, changed-file Prettier and both
  production builds pass.
- Live against the local database: super admin signed in, Admin nav appeared, overview counts loaded, users list and
  edit dialog rendered, a user was created through the form (invitation sent), deactivated with the inline confirm,
  roles page showed 12 bundles, and the 390px layout used the closed Admin menu. No console errors.
- Live rules: an `admin` user saw 11 roles (no super), was refused super-role grant, super-account edit, MFA reset and
  self-deactivation, and unknown list filters returned 400. The temporary probe accounts and their audit rows were
  deleted afterwards.
- Live ADM-2: all nine list endpoints loaded; a full test dataset was created through the API, a branch was created,
  renamed and deactivated through the UI, duplicate code returned 409, overlapping TAT returned 422, alert > max
  returned 400, and an inactive branch left `/reference/master`. All nine pages loaded at 1440px and the branch list at
  390px with no console errors. Test rows were removed afterwards.
- Live ADM-3: security and casefile feeds loaded (558,456 casefile events); reference, source, actor, action and date
  filters verified; unknown filter 400 and malformed reference 422; CSV export downloaded; a probe user's NRIC appeared
  in the audit row as `[redacted]`, never as the raw value. Security/detail/export flows checked at 1440px and the list at
  390px with no console errors. Probe user and audit rows were removed afterwards.
- Live ADM-4: settings loaded; maintenance was toggled through the form, the global and sign-in banners appeared, a
  non-super feature request returned 503 `MAINTENANCE`, sign-in stayed available, super access continued and disabling
  cleared the banner. A synthetic failed outbox row was requeued and a temporary session family was revoked (its refresh
  then failed). Email test used the log transport; storage (193,619 documents, 146 GB, 49 missing) and status loaded. All
  eight pages were checked at 1440px with no console errors; test users, settings, notification and audit rows were
  removed afterwards.
- Live ADM-5: a temporary batch with two rows; manager access was refused after the D7 seed change, admin listed batches
  and rows, the detail payload redacted `insured_id_no`, one row approved and linked to
  `AA/TPBI/BI/223105/25/PG`, the other rejected with a reason. A second decision returned 422 and a reject without a
  reason returned 400; approval audit rows appeared. UI approve/reject and the 390px list were checked with no console
  errors. Test batch, rows, users and audit rows were removed; the migrated 171-row batch was untouched.
- Live ADM-6: super admin read the profile; the shared footer and sign-in page showed the tenant name, note and
  workspace. A footer-note save updated the footer immediately and was restored. `/public/tenant` and `?slug=aasb`
  returned the profile, an unknown slug 404, a malformed slug 400, an ordinary admin 403, and sign-in with an unknown
  workspace 403 while the login page explained the missing workspace. Temporary probe users and their audit rows were
  removed; the tenant row is back to its default branding.
- Live ADM-7: created four notices through the API (everyone, manager, adjuster and scheduled) plus one through the
  dialog. The sign-in board showed only the everyone notice; a manager's workspace feed showed the everyone and manager
  notices but not the adjuster one; the public payload had no author or audience. The scheduled status filter worked, a
  foreign branch returned 422, an unknown tenant 404, and dialog deactivation removed the notice from the workspace.
  Audit rows appeared. Temporary notices, users and audit rows were removed afterwards.
- Live ADM-8: `pnpm test:e2e` passed all 4 Playwright specs against the real API, Vue app and MySQL, then global
  teardown left no `zz_e2e_` users, `E2E ` notices, `E2E-` casefiles or `E2E-HQ` branch.
- Housekeeping 2026-11-27: all eleven admin tables now use `table-layout: fixed` with an explicit `<colgroup>` and the
  same 12px header rail as data cells. The empty Job runs table, populated Users/Sessions/Audit/Integrations/Master Data
  tables and the 390px card layout were verified; header and body columns match exactly and no header clips.

### Pending

None. The admin slices are complete; future work is the Phase 5/6 product scope in `docs/progress.md`.
