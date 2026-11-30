# ADJors — final design system

**Status:** final. The Design-05 direction is ported into `apps/web`; this file is the single source of truth for every
page and component from here on. The static files in `HTML/` are the visual record, not a second specification.

**Last updated:** 2026-11-26
**Product:** ADJors — Adjusters Online Reporting System
**Deployed for:** Associated Adjusters Sdn Bhd (AASB), a Malaysian licensed loss adjuster and investigator
**Built by:** Merit Techlab, a Merit Skills Academy Sdn Bhd company — <https://www.merit.edu.my/tech>

---

## 1. Brand and shell

### Product name

The header carries the **text wordmark only**:

- `ADJ` in Ink, `ors` in AASB Green — no logo mark.
- Tagline underneath: **Adjusters Online Reporting System**.
- AASB is the firm using the workspace, not the product name. It belongs in the footer.

### Shell

`AppShell` composes the product frame:

```text
AppShell
├─ AppHeader      ProductBrand · nav (config) · account / role / sign out
├─ SideNav slot   optional two-column section navigation
├─ page slot
└─ AppFooter      AASB bottom-left · Merit Techlab bottom-right
```

- `AppHeader.vue` owns the global destinations: **Casefiles**, **Search**, **Claims** (claim read), **Reports**
  (report.view) and **Admin** (permission only). The brand sits left, a 1px divider separates it from the menu, and the
  account stays right with the notification bell, profile avatar and name. The role chip is gone; roles and permissions
  belong on `/profile`. The bell uses the brand blue so it reads as a global action, not passive chrome; its unread
  badge is the danger red. Below 760px the menu moves to a second row instead of squeezing the account, and the bell panel
  becomes a full-width sheet under that row.
- **Welcome is the post-login landing page.** `/` redirects to `/welcome`; `/casefiles` is the working queue. When the
  user has TAT attention, the Welcome **TAT attention** dialog opens first; the unread-notification dialog waits for its
  close event, so the two overlays never stack. Both are once-per-session and keyed by user.
- A page-level **Back** button sits at the top-right of the content on every authenticated page. It uses router history
  and falls back to Casefiles for a deep link; it is hidden on Welcome and Casefiles unless there is history. On narrow
  screens it becomes full width. It is a convenience, never a substitute for the breadcrumb.
- `SideNav.vue` is the contextual menu for a section with sub-pages. The admin dashboard (Users, Reference data,
  Settings, Jobs) uses it through `AppShell`'s `sidenav` slot; the shell does not need another layout.
- `AppFooter.vue` is shared by the app and the auth pages (`narrow` on auth).

### Footer — exact copy

Left, with the tenant logo at 24px (the bundled AASB mark when none is set):

> **Associated Adjusters Sdn Bhd**
> Licensed Loss Adjusters & Investigators

The name, note and logo come from the tenant profile (ADM-6), so a second firm renders its own identity without a code
change. The default profile carries the AASB copy above.

Right, with the Merit logo at 22px and the link to `merit.edu.my/tech`:

> Built by [Merit logo] **Techlab**

The Merit logo already carries the word “Merit”, so the footer says **Techlab**, never “Merit Techlab”. Do not add the
parent-company line back to the footer.

### Sign-in

Keep the existing Vue auth layout. It uses the same text brand and the same tenant/Merit footer; the product sign-in is
not the Design-05 mockup login. A workspace slug (an explicit `?tenant=`, or a tenant subdomain when
`VITE_TENANT_BASE_DOMAIN` is configured) selects the firm and is sent with sign-in and forgot-password, so an email is
scoped to its tenant. ADJors remains the product. A quiet notices board under the form shows tenant-wide bulletins; role- or
branch-targeted notices wait for the signed-in workspace.

---

## 2. Principles

1. **Paper first.** The page is white. Use hairlines, Mist strips and type for hierarchy; colour carries action, state,
   risk and brand.
2. **Every workflow action is a prominent, distinct key.** Each available transition is a filled, tone-coded button with
   an icon above its verb; no safe transition is hidden behind "More actions".
3. **Edit is a warning, Cancel is a danger.** Edit sits in the Case Information card header. Cancel lives in the danger
   zone at the bottom; never among the transition buttons.
4. **Menus are temporary.** Every menu closes on Escape and on a pointer-down outside it. Collapsible cards are content,
   not menus, and stay as the user left them.
5. **The row is the link.** The AASB reference is not underlined on hover; the row background and left accent show the
   target.
6. **One documents entry point.** The case ribbon’s “Open documents” is the only documents link on the detail.
7. **No invented data.** Do not fake TAT counts, activity, exports or statistics. Mark features pending instead.

---

## 3. Tokens

### Colour

| Name            | Value     | Token                    | Use                                              |
| --------------- | --------- | ------------------------ | ------------------------------------------------ |
| Paper           | `#ffffff` | `--color-paper`          | Page, cards, dialogs                             |
| Ink             | `#202020` | `--color-ink`            | Headings, values, button labels                  |
| Graphite        | `#646464` | `--color-graphite`       | Secondary text, nav, helper copy                 |
| Ash Gray        | `#6b6b6b` | `--color-ash-gray`       | Metadata, timestamps, labels (AA-adjusted)       |
| Mist Panel      | `#f9f9f9` | `--color-mist-panel`     | Toolbars, dialog footers, empty states           |
| Chip Gray       | `#f1f1f1` | `--color-chip-gray`      | Neutral pills, segmented tabs                    |
| Hairline        | `#f0f0f0` | `--color-hairline`       | 1px borders and dividers                         |
| AASB Blue       | `#0d4e95` | `--color-primary`        | Primary action, links, current state, icon tiles |
| AASB Blue hover | `#0a3f7a` | `--color-primary-hover`  | Primary hover                                    |
| AASB Green      | `#069349` | `--color-accent`         | Brand dot, Closed marker, success accents        |
| Green Ink       | `#057a3c` | `--color-success`        | Success/Closed text and buttons                  |
| Info wash       | `#eaf1fa` | `--color-info-wash`      | Info pills, tinted card and dialog headers       |
| Success wash    | `#e8f6ee` | `--color-success-wash`   | Success pills, Documents header, upload dialog   |
| Amber           | `#b45309` | `--color-warning`        | Warning/pending text                             |
| Amber strong    | `#92400e` | `--color-warning-strong` | Warning text on wash                             |
| Amber wash      | `#fff8ed` | `--color-warning-wash`   | Edit button, pending cards, edit dialog header   |
| Danger          | `#b42318` | `--color-danger`         | Destructive text, delete/cancel buttons          |
| Danger strong   | `#912018` | `--color-danger-strong`  | Danger dialog title                              |
| Danger wash     | `#fdf1ee` | `--color-danger-wash`    | Danger zone, cancel/delete dialog header         |
| Fog Gray        | `#767676` | `--color-fog-gray`       | Placeholder and non-essential metadata           |
| Focus ring      | —         | `--focus-ring`           | `rgba(13, 78, 149, 0.35)`                        |

Semantic aliases (`--color-info`, `--color-success`, `--color-warning`, `--color-danger`) point at the values above.
Never use brand colour as decoration; it must mean action or state.

### Type

| Role              | Size / weight                | Token / note        |
| ----------------- | ---------------------------- | ------------------- |
| Page title        | 28px / 500, -0.28px          | `--text-heading`    |
| Workflow title    | 18px / 500, -0.2px           | local               |
| Card title        | 15px / 500                   | `--text-card-title` |
| UI body           | 13px / 400, 1.54             | `--text-ui`         |
| Button / nav      | 13px / 500 or 450            | `--text-nav`        |
| Small data        | 12px / 400–500               | `--text-date`       |
| Field label       | 10px / 500, 0.5px, uppercase | `--text-label`      |
| Reference / money | 12px mono                    | `--font-mono`       |

Inter for everything; mono for references, dates in tables and amounts. No serif in the app.

### Space, shape, elevation

- 4px base unit; common gaps 6, 8, 10, 12, 16, 24, 32.
- Buttons 8px radius, 34px normal / 30px small / 26px extra-small.
- Inputs 8px radius, 40px (34px in the list toolbar).
- Cards 12px radius, 20px padding. Panels 12px. Pills 9999px.
- Cards use a 1px hairline, no drop shadow. Buttons use Hairline Lift. Dialogs use the product-window shadow.
- Page max 1244px; 48px gutters (32px under 640px). Topbar 64px.
- Detail grid `minmax(0, 1fr) 320px`, 24px gap; collapses at 1050px.

### Motion

150–200ms, `cubic-bezier(0.22, 1, 0.36, 1)`, on background, border, colour and transform. No page-load choreography.
Respect `prefers-reduced-motion`.

---

## 4. Pages

### 4.1 Casefiles Home

Composition, top to bottom:

1. Breadcrumb.
2. Page head: "Working queue" / "Archive" pill, total in scope, **Casefiles** title, one-sentence description,
   `New casefile` (opens the Register casefile dialog; hidden for a role without `casefile.create`), and the
   **Search** link.
3. **Queue summary** (see §7): Active files, Archived, TAT due today, New / pending docs.
4. Toolbar: Active/Archive tabs; search; stage filter; Sort menu.
5. Table card and pager.
6. Footer.

Table columns (7):

| Column            | Sort keys             | Cell                                            |
| ----------------- | --------------------- | ----------------------------------------------- |
| Reference         | reference, department | AASB reference + flag dot                       |
| Insured / vehicle | insured, vehicle      | Insured name + vehicle (mono)                   |
| Insurer / branch  | insurer, branch       | Insurer name + branch name                      |
| Stage             | stage                 | `StagePill` (short label)                       |
| Adjuster          | adjuster              | Active adjuster username/full name, upper-case  |
| DOA / days        | received, days        | DOA, with the days-open pill stacked beneath it |
| Last updated      | updated               | `DD/MM/YYYY` (full timestamp on hover)          |

- Whole row opens the casefile. The reference is a real link stretched over the row; keyboard and middle-click work.
- **No hover underline on the reference.** Hover washes the whole row; the TAT accent stays red or amber.
- **Branch acceptance is pinned.** For a branch manager or branch clerk, rows at `INTAKE/ASSIGNED` (the BRAC stage)
  sort ahead of everything else in either direction, with a 6px brand-blue left edge. It overrides the TAT amber/red
  edge because the branch itself is the blocker; the TAT days and state remain in their cells.
- All sort keys are server-side (`sort` query parameter). Home and Detail-Search start on **Days open**, largest first, so
  they also list files with no TAT threshold. Stage, adjuster, TAT and days are computed sorts; the server appends `id`
  as a stable tiebreaker. **TAT due** orders overdue first, then alert, then within TAT, then files with no threshold;
  selecting it again reverses the order.
- TAT colouring is a 6px left accent on the reference cell plus the days-open pill: dark red at or past maximum, amber
  in the alert band, green within TAT. Files with **no threshold for their insurer × classification are never due**,
  however many days have passed; they carry no accent and a neutral pill. Closed and cancelled files stop counting on
  the closing/cancellation date, so the days figure is the time taken to finish the file.
- The "N files in scope" count is a prominent chip in the page head on both Home and Detail-Search.
- Below 720px the table becomes one card per file; the toolbar’s Sort menu is the mobile sort path. Card order:
  reference, insured/vehicle, insurer/branch, stage, then Adjuster / DOA / Last updated.
- The pager carries rows-per-page (25/50/100), first/previous/next/last and "Page X of Y".
- The reference/department and insured/vehicle and insurer/branch headers expose two sort keys each, separated by a
  hairline.

**Register casefile.** The New casefile button opens the wide, info-toned `AppDialog` with V3's Add Case field order:
department, classification, branch, insurer, claim handler, claim number, date of assignment, date of loss, vehicle,
state, place of loss, insured name and the insurer's comment. Required: department, insurer, claim number, both dates
and the comment. The server fixes `INTAKE` / `UNASSIGNED`, stores the assignment date in `received_at` and
`insurer_assigned_at`, records `REGISTERED`, builds the AASB reference and returns it. Classification follows the
department and the handler follows the insurer. **Only HQ roles (admin, manager, clerk) may register a file**; branch
roles take over after handoff. On success the queue stays open and shows a success toast with an **Open** action; an
optional "Open the casefile after saving" checkbox opens the detail immediately for the occasional single-file case.

### 4.2 Casefile detail

Composition:

1. Breadcrumb: `Casefiles / <id>` (the short numeric reference). The full AASB reference is the prominent line immediately below the status pills, at 15px mono, and appears once.
2. Page head: stage pill(s), flagged pill, reference, title (insured + vehicle), subtitle (department / classification /
   insurer). The “…” menu holds Edit and Cancel; it closes on Escape/outside.
3. Case ribbon: branch, handler (initials), received, loss date/place, document count; **Open documents**.
4. Case progression: New → Investigation → Editing → Approval → Formatting → Invoicing → Dispatch → Closed. Closed is
   green; cancelled files show the cancelled line instead of the track.
5. Layout:
   - Main: Workflow card; Case Information; Insured Details; Insured Driver Details; Insurer Details; **Comments**;
     Additional details (when populated); Documents; Investigation claim.
     - The six secondary cards — Insured Details, Insured Driver Details, Insurer Details, Comments, Documents and
       Investigation claim — start collapsed. Case Information, Additional details, Assignments, Recent activity and File
       summary start expanded.
   - Rail: Assignments; **Recent activity**; File summary.
6. Danger zone: Cancel casefile, with a reason and a final danger confirmation.
7. Dialogs.

The four detail cards use two-column facts on desktop and one column below 720px. The label is **NRIC**; a caller with
`casefile.nric.read` sees **Reveal**, then the number in mono with **Hide**. A caller without the permission sees
"On file", and a source record with no NRIC always reads "Not on file". "Not on file" means the source had no NRIC, not
that the value is hidden. The number only arrives through the audited reveal request; it is never part of the detail,
list, search or export payload (see §6).

**Workflow card.** Show every available forward transition as a large tone-coded action button in one wrapping row. Each
button carries an icon above its verb; the tone is stable per action (blue, green, amber, violet, teal, rose or slate).
Do not add a "More actions" disclosure for transitions. Cancel is not in this row. The footer quietly states assignment
count and claim-captured state.

**Assign branch (HQ handoff).** Opens the full record editor prefilled, with **branch mandatory** and no "Assign TO".
The fields, branch, `INTAKE` / `ASSIGNED` position and the `BRANCH_ASSIGNED` event are one write. A branch is a
destination field, not a person: there is no BRANCH assignment row. The branch manager or clerk then uses **Accept
branch** to choose an adjuster from that branch; that is the first person assignment. A branch-scoped caller can only
accept a file in their own branch, and the adjuster must belong to it. A branch can never transfer the file to another branch.

**Adjuster/clerk transfer.** An active adjuster or clerk assignment shows a small **Transfer** action. The dialog picks
another person in the same branch, optionally records a reason, ends the old assignment as `TRANSFERRED`, opens the new
one and writes `ADJUSTER_TRANSFERRED` / `CLERK_TRANSFERRED`. The phase and work state do not change. The new assignee
keeps an acceptance that already happened; an unaccepted role still has to accept.

**Acceptance and assignee roles.** Only a **branch manager or branch clerk** may accept a branch; HQ admin/manager/clerk cannot. The picker and API enforce: adjuster → **adjuster**; clerk → **branch clerk or branch manager**; editor → **editor or branch manager** (a branch manager must be in the file branch). Branch roles cannot edit or cancel a file (`casefile.update` / `casefile.cancel` are HQ-only).

**Documents.** One entry point: the ribbon's **Open documents** button. It opens the Documents `<details>` and scrolls
it into view with an 84px sticky-header offset; it is not a hash anchor, so a second click or an existing `#documents`
hash cannot turn it into a no-op. Do not add a second "View documents" link in the workflow footer. The Documents card is
collapsible and keeps its tinted green header, four groups and role-gated upload/download/delete.

**Completing editing.** The transition dialog requires **I have uploaded the edited case report** and the API refuses a
`COMPLETE_EDITING` transition when the Editor's Report section has no active file, so the confirmation is not a
client-only checkbox. If the section is empty, the dialog says so and offers **Upload now**. Completing investigation
keeps the V3 claim-check confirmation.

**Comments.** A collapsible blue card after the four detail cards. It shows the thread oldest-first with author
(username, falling back to full name), timestamp and body. **Any reader may post**; management (`casefile.update`) may
soft-delete. Posting writes `COMMENT_ADDED`; deleting writes `COMMENT_DELETED`. The composer is a 2000-character
textarea with a counter and is disabled while empty/posting. The 1,622 non-empty V3 comments are migrated; 12 empty V3
rows were skipped.

**Recent activity.** A rail card after Assignments and before File summary. It shows the latest six `casefile_event`
rows for that file, with a dot, human label, actor and timestamp; migrated rows carry a neutral **Migrated** tag.
**View all** appears only for `admin.audit` and opens the full per-file feed (up to 100) in an `AppDialog`. The feed is
strictly per casefile; the global audit page is a later admin slice.

**File summary.** Created, last updated and document count.

### 4.3 Detail-Search

`/casefiles/search` is the V3-style Detail-Search page and the only place **Export** lives. It is a deliberate
**tenant-wide read**: every signed-in user can find any file in the firm, active or archived, and the result opens a
read-only summary dialog instead of the scoped casefile page. It never crosses the tenant; the regular list and detail
routes keep their branch/assignment scope. This is an explicit product decision; the SRS baseline filtered Advanced
Search by visibility and recorded the client-side scope as defect SRCH-04.

- Filters: keyword, insurer, branch, department, file classification, adjuster, status, vehicle number, AASB reference,
  and a start/end DOA window. Classification is enabled after a department; the adjuster picker is enabled after a
  branch. Every filter combines and resets the page to 1.
- **Status** is the 18 V3 stages. With no status, the search includes active and archived files.
- Clicking a row opens the read-only dialog. It shows the file, loss/parties, representation, timeline/invoice fields,
  the active adjuster/editor/clerk, and a **Final reports (N)** list at the top-left. Each report downloads on click.
  A toast says `N final report(s) available`, or `NONE` when there are none.
- **Export current page** and **Export all (filtered)** post the same filters and return the V3 **File Report** `.xlsx`:
  the same 20 columns, title and `FILTERED BY` rows, frozen header, `DDEEFF` header fill, thin borders, exact column
  widths and days-descending rows. Current-page export uses the same page window; all-filtered has no row cap.
- The Active/Archive tabs are not repeated; the status filter is the one scope control.
- **Scope isolation:** the scoped Home list and tenant-wide Detail-Search use separate query keys. Previous-page data is
  reused within one scope only, never across the two, and entering either surface clears the other's filters and
  keyword. A tenant-wide result set can neither flash on the scoped Home nor filter it.

### 4.4 Admin

`/admin` is a section inside the normal `AppShell`: `AdminLayout` passes a grouped `SideNav` to the shell and renders a
nested `RouterView`. The top nav carries only **Admin**; the side nav carries the sub-pages.

- **Foldable rail.** The desktop side nav lands expanded with every group closed, so the labels are visible over the
  overview. The header toggle folds it to a 72px icon rail. In the rail, each group is a tone-coloured icon button:
  clicking one unfolds the menu and opens that group. A deep link opens only the group that owns the current route, so
  `/admin` always lands clean on the overview. Below 900px the same nav is a closed **Admin menu** disclosure.
- **Group cards.** Each titled group is a collapsible card with its own tone — Users & access violet, Organisation green,
  Insurance amber, Documents teal, Oversight rose, System slate. The card header carries the group icon, label, Super
  marker and chevron; the items inside carry matching icons and share the group wash on hover and current state. Overview
  is a standalone blue card above the groups, not a heading.
- **Admin cards.** `AdminPanel` is the one card shell: tinted header with an icon tile, title, optional subtitle, badge
  and actions; paper body; optional mist footer. It follows the same header rhythm as `AppDialog`, so overview metrics,
  quick links, the directory table, role bundles and planned pages no longer invent a second card language.

- **Access.** The Admin link and the area guard require **any** admin permission (`admin.users`, `admin.masterdata`,
  `admin.settings`, `admin.jobs`, `admin.audit`, `integration.view`, `integration.approve`). Each page adds its own
  permission. A user without an admin permission is redirected to Casefiles, and the API refuses the same route.
- **Tiers.** The System group (Settings, Email, Claim settings, Maintenance, Jobs, Sessions, Storage, Status) is
  super-admin only: it is hidden from `admin` users by permission and marked **Super** in the side nav. A **Super admin**
  pill sits in the page head when the caller holds that role.
- **Groups.** Overview; Users & access (Users, Roles); Organisation (Branches, Departments, Classifications, States,
  Districts); Insurance (Insurers, Handlers, TAT thresholds); Documents (Document types); Oversight (Audit,
  Integrations, Bulletins); System.
- **Page head.** `AdminPageHeader` is the one admin head: an “Administration” pill, the optional Super pill, title and
  one-sentence lede, with the page action on the right.
- **Tables.** The admin table uses the casefile vocabulary: hairline table, server-side sort, search, filters, pager and
  one card per row below 820px. Static columns are not used for admin lists. Every admin table carries an explicit
  `<colgroup>` with `table-layout: fixed`, so empty and populated states share the same column geometry; header cells use
  the same 12px rail as data cells, and `.admin-sort` fills the header cell so the whole header remains clickable.
- **Overview.** One aggregate call, real counts only (users, branches, departments, insurers, casefiles, integration
  rows, failed jobs, documents missing bytes) plus the worker’s last run. It is not the directors dashboard and does not
  carry the queue cards.
- **Users & access (ADM-1).** Search, role/status filters and server sort; create and edit in the wide `AppDialog`.
  Create takes **no password**: it sends the existing single-use invite/reset link. Edit covers roles, branches,
  departments and a write-only NRIC; scope or status changes revoke the user’s sessions. Deactivate and MFA reset use
  inline danger confirmations. The super-admin role is hidden from non-super callers, and the last active super
  administrator cannot be removed or deactivated.
- **Master data (ADM-2).** Branches, departments, classifications, states, districts, insurers, handlers, TAT thresholds
  and document types share one `AdminMasterView`: a permission-guarded page header, one filter bar, one server-sorted
  table with real usage counts, and one wide `AppDialog` with tone-matched form sections. Codes are unique per scope and
  stored upper case; no row has a delete action. Deactivate/reactivate is inline and audited, inactive rows leave the
  pickers, and TAT windows are effective-dated and overlap-checked.
- **Global audit (ADM-3).** Two tabs — **Security & administration** (`audit_event`) and **Casefile events**
  (`casefile_event`) — in one `AdminAuditView`. Date range, actor, action/event code, entity type/id, casefile reference
  and source filters; newest/oldest order; pager. The table shows occurred, actor, action label + code, entity or
  casefile reference, summary and source. Row detail shows the redacted before/after or the event payload in a monospace
  block. It is read-only; CSV export is super-admin only. The API redacts passwords, secrets, tokens, NRIC values and
  credentials before serialising.
- **Integrations (ADM-5).** One `AdminIntegrationsView`: the batch table (source, file, received, row count, status,
  error) and the row review queue (external case, claim, status, casefile link, reviewer). A batch filters the rows; the
  toolbar adds status and free-text search. Row detail shows the redacted payload in a monospace block. Approving links
  exactly one matching casefile by trimmed claim number and never creates one; rejecting requires a reason. Both decisions
  store the reviewer/comment and write an audit event. Read is `integration.view`; decisions need `integration.approve`,
  and D7 now keeps both to admin/super (the V3 clerk/manager grants are removed by the seed).
- **Tenant profile (ADM-6).** One `AdminTenantView` under System: legal name, short name, workspace slug, footer note and
  logo URL, with a live footer preview. The session now carries the tenant profile, the shared footer reads it (the
  public `/public/tenant` lookup covers anonymous pages), and sign-in/forgot-password send the resolved workspace slug.
  Every save writes `ADMIN_TENANT_UPDATED`; the slug is unique and changing it changes sign-in links.
- **Bulletins (ADM-7).** One `AdminBulletinsView` under Oversight: a filterable notice table and one wide create/edit
  dialog with severity, body, start/expiry window, active switch and role/branch audiences. Empty audience means
  everyone; targeted notices show only to matching signed-in users. Deactivate replaces delete and writes
  `ADMIN_BULLETIN_*` audit rows. The sign-in page renders a quiet board under the form (`SignInBulletins`) for
  tenant-wide notices only; the signed-in shell shows the scoped feed (`WorkspaceBulletins`) above the page. Neither
  surface exposes the author or the audience rules.
- **System & operations (ADM-4).** The System group is super-administrator only in the navigation and in the API. The
  eight screens:
  - **Settings** - deployment-owned session/mail facts read-only, notification switch, a **Scheduled jobs** group for the
    Merimen integration scheduler and the TAT midnight digest (both default off), and shortcuts to the operational pages.
  - **Maintenance** — the switch, message and optional UTC window; an active window blocks every feature route for
    non-super users with a 503 `MAINTENANCE` envelope, while sign-in, refresh, reset and the public banner stay available.
    Super administrators pass through to turn it off.
  - **Email** — active transport, sender, SMTP host/port/secure and auth presence (never credentials), plus a test send
    that uses the deployment transport.
  - **Claim settings** — typed manager/payroll review windows stored for the monthly-claim slice.
  - **Jobs & outbox** — `job_run` history with stats/error, outbox totals, and requeue for a failed email.
  - **Active sessions** - one row per user + device + IP, with the number of live refresh-token families, earliest
    start, latest expiry and **Revoke all**. A repeated sign-in from the same browser is a count, not two identical rows.
  - **Storage health** — read-only document totals, missing bytes, duplicate hashes and counts by section and type.
  - **System status** — API uptime, DB latency, worker last run, outbox backlog and release.
- **Audit.** The global audit page (`admin.audit`) is ADM-3; the per-file feed is already live. Bulletin changes appear
  in the security feed with their before/after.

### 4.5 Audit / Recent Activity

The per-file feed is implemented from `casefile_event` (V3 events already carry their reconstructed dates; new V4
events carry real timestamps). The activity endpoint is scoped to a readable casefile; the UI gates “View all” by
`admin.audit`. The cross-file security and casefile audit screen is **ADM-3** (`/admin/audit`).

### 4.6 Monthly claims (P5-08)

> **Target workflow:** `docs/claims-v4.md`. The active/current/pending tabs, PRE-DRAFT forecast, full A/B/C editors and
> Section A warning are live; the SRS still adds lock/correction, PENDING transfer, documents, report and bookkeeping.

**Dashboard (`/claims`).** The same shell as the casefile queue. The header states the scope ("Claims office" or "My
claims"), the group count and an admin-only **Create missing group** repair action when the setting is enabled. Seven
compact stat cards (all, drafts, manager, payroll clerk, payroll manager, queried, paid) come from the list's `counts`,
not seven requests; a note says they count all invoice months while the tabs are month-scoped. Filters are month,
status, branch and adjuster (branch first; the adjuster list is branch-scoped), with a **Clear filters** action. The
table is month, adjuster, branch, status pill, line count, Section A total, total, paid and updated. The footer uses
the same First/Previous/Next/Last and 20/50/100 pager as Casefiles and Bookkeeping.

**Detail.** Month as the h1, adjuster/branch/line-total underneath, status pill above, paid amount on the right. The
action bar shows only the transitions this caller may perform. Facts are activated/submitted/paid/active receipts/row
version. Then Section A, B and C cards, receipts, and a two-column Notes/Activity block.

**Rules made visible.**

- Section A is live from invoiced casefiles while the group is a draft; the card says so. On submit it is frozen, and
  the copy changes to “frozen when the group was submitted”.
- Section B/C **Edit** appears only for the owning adjuster while the group is a draft. A submitted group is changed by a
  query, never by silently editing the numbers.
- The manager and payroll buttons follow the state machine; **Query** and **Reject** require a reason. An administrator
  with `claim.admin.override` sees the same step with an override-reason field.
- **Mark paid** requires an amount; the receipt is created in the same transaction and appears immediately.
- The activity block labels every status change, section edit, note and receipt; the value is never duplicated into the
  event payload.

**Status pills.** Draft/pending grey, review amber, approved blue, paid green, queried/rejected red — the same tone
language as the casefile stage pills.

**Responsive.** The stat grid goes 7 → 4 → 2 columns; the facts 6 → 3 → 2; Notes/Activity stack below 1000px; tables
scroll inside their card and never widen the page.

---

## 5. Components

### Buttons

| Variant      | Look                                 | Use                                           |
| ------------ | ------------------------------------ | --------------------------------------------- |
| Primary      | AASB Blue fill, Paper label          | The one next workflow action / dialog confirm |
| Secondary    | White key, Hairline Lift             | Other safe actions, dialog cancel             |
| Ghost        | Transparent, Graphite label          | Tertiary/row actions                          |
| Warning      | Amber wash, amber border, amber text | Edit details                                  |
| Danger       | Paper with danger border/text        | Cancel trigger in the danger zone             |
| Danger solid | Danger fill, Paper label             | Final cancel/delete confirm                   |
| Link danger  | Text-only danger                     | Document delete in a row                      |
| Disabled     | 50% opacity, no pointer              | Unavailable action                            |

One filled primary per area. Labels are sentence-case verbs.

### Action feedback

Every casefile mutation ends with a toast: register, edit, each workflow transition and cancel, assign branch, transfer,
document upload/delete and comment add/delete. The toast is success-toned, appears bottom-right and auto-dismisses; a
creation toast carries **Open**. Validation and failed actions stay inline in the form or dialog, not in a toast. Admin
pages keep their page-level success banner for module actions.

### Menus

A menu is a `<details>` disclosure with a summary/button and a white panel. Every menu closes on **Escape** and
**pointer-down outside**; use `apps/web/src/composables/useDismissableDetails.ts`. Multi-select popovers (stage filter)
stay open while the user checks options, then close on the same rule. Collapsible cards are not menus and keep state.
The current menus are the stage filter, the Sort menu and the detail “…” menu.

### Pills and stage pills

22px tall, 11px/500, 5px state dot. `StagePill.vue` owns the workflow palette:

- New/pending/branch: neutral.
- Investigation/formatting/dispatch: blue.
- Editing: violet.
- Approval/hold: amber.
- Invoicing/closed: green.
- Cancelled: neutral.

Status pills use info/warning/success/danger/neutral washes. Never colour a whole row.

### Cards

White, 1px hairline, 12px radius, 20px padding. Title 15px/500. Tinted headers only for the operational cards:
Documents green, Claim amber, Assignments violet, the four detail cards blue, Additional details blue. The body stays
Paper. Cards do not float on shadows.

**Collapsible cards** are `<details>` with `<summary class="card-head">`; the header row is the control. The caret points
down open, right closed. Actions inside a summary must call `@click.stop.prevent` so they do not toggle the card. Cards
are expanded by default unless the casefile detail explicitly starts a secondary card collapsed.

**Admin cards** use `AdminPanel`: the same white/hairline card body, with a tinted header carrying an icon tile, title,
optional subtitle, badge and actions, and an optional mist footer. The tint comes from the admin tone vocabulary
(`blue`, `green`, `amber`, `violet`, `teal`, `rose`, `slate`, `neutral`), never from arbitrary colours.

### Facts

Two-column label/value rows on desktop; one column at 720px. Label Ash, value Ink, hairline between rows. Long values
wrap; the wide modifier puts the value after the label and left-aligns it.

### Case ribbon

White card with a 2px blue→green top accent; branch, handler, received, loss, document count; one `Open documents`
button. Collapses to a column on mobile.

### Stage track

Eight live phases. Completed steps carry the stage colour, the current step is filled and ringed, Closed is green.
Approval/hold is amber; Editing is violet; Formatting is teal; Invoicing is blue; Dispatch is blue. Cancelled files
show a quiet red line instead of the track.

### Dialogs — one shell

**Every dialog uses `AppDialog.vue`** (the Edit casefile dialog already does).

- Header: tinted wash by intent, a tone dot and the title; close button.
  - `info` — blue wash (transitions).
  - `warning` — amber wash (Edit casefile).
  - `success` — green wash (Upload document).
  - `danger` — red wash (Cancel, Delete).
  - The optional `subtitle` carries one quiet line of scope or rule under the title; it inherits the header tone.
- Body: Paper, 20px padding, 14px gap, scrolls inside the panel. Long admin forms are split into tone-matched
  `.admin-form-section` blocks (header + paper body), so the dialog reads as sections rather than one field wall.
- Footer: Mist strip, hairline top, right-aligned Cancel + confirm.
- Width: 520px default; `wide` 700px for the two-column Edit form.
- Destructive confirms use `btn-danger`, never primary.
- Form fields use the same `.field` / `.field-label` / `.input` vocabulary as the page.
- Upload uses the dashed `.file-drop` zone with the format/size hint; the native picker is an invisible overlay.

The screenshot of the old Edit dialog (plain header, no body rhythm) is superseded by this shell. Do not build a
one-off dialog again.

### Forms

Labels above fields; 40px inputs (34px in dense toolbars); visible border; blue focus ring; error text below; file drop
for uploads; every state covered. Do not rely on placeholder text as the label.

### Documents

Four groups: Initial, Adjuster Report, Editor's Report, Final Report. Group header + Upload (permission-gated). Row:
icon, type name, size · date, Download, Delete (admin/manager). Empty states are quiet lines. Missing bytes say
“File unavailable”.

### Investigation claim

Two-column label/amount list, total in mono, Captured/Not captured pill. The complete-investigation dialog groups the
eight amounts and confirms an all-zero submission.

### Assignments, activity and danger

Assignments use a 7px dot, role label, person, timestamp and green “active”/grey “ended”. Recent Activity uses the same
rhythm once the audit feed exists. The danger zone is a red-washed full-width strip below the detail grid with a reason
and a final danger confirmation.

---

## 6. Data and API mapping

### Sort keys

| UI key     | Server mapping                                           |
| ---------- | -------------------------------------------------------- |
| reference  | department name → classification code → id (composite)   |
| department | `department.name`                                        |
| insured    | `insured_name`                                           |
| vehicle    | `vehicle_no`                                             |
| insurer    | `insurer.name`                                           |
| branch     | `branch.name`                                            |
| stage      | legacy-stage rank from `phase` + `work_state` (computed) |
| adjuster   | active `ADJUSTER` assignment name (computed)             |
| received   | `received_at`                                            |
| updated    | `updated_at`                                             |

Default `-updated`. Always append `id` as a tiebreaker so pagination cannot repeat or skip a row. Computed sorts rank
the in-scope ids and fetch only the requested page; if the archive ever makes that expensive, denormalise the key.

### Detail facts

- Case Information: reference, department, classification, claim number, branch, received, loss date/time/place,
  postcode, state/district, legacy reference, flag reason.
- Insured Details: insured, NRIC, phone, email, vehicle, model.
- Insured Driver Details: driver, NRIC, phone, email, police report no/date.
- Insurer Details: insurer, claim handler, policy, assigned date, cover, comment.
- Additional details: third party (with NRIC when the person exists), representation, invoice/closure, cancellation —
  only when populated.
- NRIC ciphertext never reaches the client. The detail sends `*_nric_on_file`; plaintext comes only from the reveal
  endpoint, one field per request.
- Money is a decimal string formatted with `formatMoney`; dates are business dates (`DD/MM/YYYY`).

### NRIC visibility — P5-02 (live 2026-11-28)

The ETL seals the V3 `insuredIC`, `insuredDriverIc` and `thirdPartyClaimantIc` values. The current database holds
**7,992 insured**, **1,835 driver** and **1,641 third-party** sealed NRICs; a source null stays null.

- The detail API sends only `*_nric_on_file`. **“On file”** means a sealed value exists; **“Not on file”** means the V3
  source had no NRIC. It is not a development placeholder, and case 236982 genuinely has none.
- `POST /casefiles/:id/nric/reveal` with `{ field }` decrypts **one** field. It requires `casefile.nric.read` **and**
  the normal file row scope, so Detail-Search does not widen decryption. The response is `Cache-Control: no-store`.
- The permission is held by HQ clerk/manager/admin/super, branch clerk/branch manager and adjuster. Editor, director,
  account and payroll do not get it.
- Every reveal writes `NRIC_REVEALED` with the actor and `{ field }`; the value is never written to an event or log. The
  activity feed shows “NRIC revealed · Insured/Driver/Third party”.
- Do not expose ciphertext, add a client-side decrypt, or include an NRIC in list/search/export. The reveal route is the
  only path.

---

## 7. Queue summary decision

The four cards — **Active files, Archived, TAT due today, New / pending docs** — are live on **Casefiles Home**, not
the directors dashboard. They are operational queue signals (what the clerk should work next); the directors dashboard
is for firm-wide trends and different KPIs.

- Load with one `GET /casefiles/stats` aggregate call, fetched in parallel with the first page. Do not issue four list
  queries. The payload is small; the cards render while the table settles.
- The endpoint applies the caller's tenant and row scope. **Active files** counts the seven active phases; **Archived**
  counts closed and cancelled; **TAT due today** counts active files at or past their maximum effective TAT;
  **New / pending docs** counts `NEW` plus `PENDING DOCUMENTS`.
- TAT uses the effective-dated `tat_threshold` rule (insurer × classification), matched on the file's received or
  assignment date. Days are counted on the Kuala Lumpur calendar. A file with no rule is never due, regardless of age.
  Closed and cancelled files stop counting on the day they left the working queue.
- The Home keeps the "N files in scope" line alongside the cards, as a prominent chip, and defaults to **Days open**
  largest first so every file—including one with no TAT threshold—appears in DOA-age order.

**Export** is not a Home action. It belongs to Detail-Search (§4.3).

---

## 8. Responsive and accessibility

- 1244px max, 48px gutters; 32px under 640px.
- 1050px: detail rail drops below the main column.
- 900px: side-nav layout becomes one column.
- 720px: list table becomes cards; stage track scrolls; facts become one column; ribbon stacks.
- 560px: dialogs use one-column forms; page padding contracts.
- Every control has a focus-visible ring; menus close on Escape and return focus to the summary; `aria-sort` marks the
  active column; row links remain real anchors; reduced motion is honoured.
- Colour is never the only cue: pills have text, errors have text, `aria-invalid` is set.

---

## 9. Component inventory

| Component / module       | Location                           | Role                                         |
| ------------------------ | ---------------------------------- | -------------------------------------------- |
| `AppShell.vue`           | `apps/web/src/components`          | Header + optional side nav + page + footer   |
| `AppHeader.vue`          | `apps/web/src/components`          | Product brand, top nav config, account       |
| `AppFooter.vue`          | `apps/web/src/components`          | Tenant identity and Merit credit             |
| `ProductBrand.vue`       | `apps/web/src/components`          | Text ADJors wordmark + tagline               |
| `SignInBulletins.vue`    | `apps/web/src/components`          | Public notice board under the sign-in card   |
| `WorkspaceBulletins.vue` | `apps/web/src/components`          | Scoped notices above the signed-in page      |
| `SideNav.vue`            | `apps/web/src/components`          | Contextual sub-navigation (admin)            |
| `StagePill.vue`          | `apps/web/src/components`          | Workflow stage pill palette                  |
| `WorkflowActionIcon.vue` | `apps/web/src/components`          | Icon set for the tone-coded workflow actions |
| `ActivityFeed.vue`       | `apps/web/src/components`          | Per-file event feed (card + admin dialog)    |
| `AdminPageHeader.vue`    | `apps/web/src/components`          | Admin page head + super-admin pill           |
| `ToastHost.vue`          | `apps/web/src/components`          | Global success/info/error toast + action     |
| `AppDialog.vue`          | `apps/web/src/components`          | The only dialog shell (tone/wide/XL/footer)  |
| `CasefileEditDialog.vue` | `apps/web/src/components`          | Edit form inside `AppDialog` (warning/wide)  |
| `useDismissableDetails`  | `apps/web/src/composables`         | Escape/outside dismissal for menus           |
| `AppDialog`/`base.css`   | `apps/web/src/styles` + components | Fields, buttons, focus, form states          |

Static reference: `HTML/components.html` is the component vocabulary board; the Vue implementation above is the final
one. Design-05 HTML remains the visual record; do not copy its superseded footer/dialog markup.

---

## 10. Change protocol

1. This `design.md` is the only design specification. If a page needs a new pattern, add it here first; then build it.
2. Reuse the shell, `AppDialog`, `StagePill`, `SideNav` and the base field/button vocabulary. No page-specific one-off
   dialog or menu shells.
3. Do not revive Variant A/B/C instructions or the old “one primary + More actions for transitions” rule. The final
   rules are in this file.
4. Static mockups are historical. The Design-05 footer, login and dialog markup are superseded by this document.
5. Every deferred feature stays visibly pending; never fake TAT, activity or export data.

---

## 11. Current implementation and pending phases

**Implemented:** ADJors shell, AASB/Merit footer, login branding, **new casefile registration from the queue**, casefile
list with 7 columns and whole-row
navigation, all eleven server-side sort keys, tabs/search/stage filter/Sort menu with Escape/outside dismissal, mobile
cards, V4 pager; the four queue cards and effective-dated TAT colouring/sorting; the tenant-wide `/casefiles/search`
filters, read-only dialog and final-report list/download; detail hero/ribbon/stage track/workflow with all transitions visible, four collapsible case cards,
additional details, documents, claim, **comments with add/management delete**, assignments, **Recent activity (last 6,
admin View all, migrated tag)**, File summary, danger zone; unified dialogs with tinted headers, warning/wide Edit,
success upload/file drop, danger deletes. The V3 comment thread is migrated (1,622 non-empty rows; 12 empty skipped).
**Admin ADM-0/ADM-1/ADM-2/ADM-3/ADM-4/ADM-5/ADM-6/ADM-7:** grouped permission-filtered `SideNav`, super-only System
tier, overview with real counts, user list/create/edit/deactivate/invite/MFA-reset, read-only roles, the nine master-data
screens (branches, departments, classifications, states, districts, insurers, handlers, TAT thresholds and document
types) with usage counts, deactivation and audited edits, the global audit with its two tabs, filters, redacted detail
and super-only CSV export, the super-only system/operations screens, the Merimen integration batch/row review with
approve/reject and casefile matching, the tenant profile with session tenant context and a tenant-driven footer and
sign-in workspace, and bulletins with role/branch audiences and the sign-in board. **ADM-8 adds the committed Playwright
admin flow in CI** (admin writes, notice board, audit record, super-only boundary).

**Pending, in the order the existing plan expects:**

| Phase / task       | Work                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| P5-07              | Reports, compliance reports, print/acknowledgement letter and claim form                                 |
| P5-10              | TAT midnight digest and double-language email (bell live; digest default off; Merimen connector pending) |
| Casefile lifecycle | Creation, branch handoff, transfer, upload confirmation and P5-02 NRIC reveal are done                   |
| Deferred V4        | Delete-request workflow; per-user landing preference                                                     |
| Delivery           | First CI run/branch protection, staging/UAT host, orphan handover, cutover                               |

**P5-06 is complete:** comments (add, list, management soft-delete), the per-file event feed and the admin View all
dialog are live. **P5-05 is complete:** the four Home queue cards load from one scoped aggregate, TAT is computed from
the effective-dated threshold (sorted and coloured without painting the row), and `/casefiles/search` carries the
advanced filters and the tenant-wide V3 File Report Excel export. **New casefile creation is complete:** the queue dialog, `POST /casefiles`, the `REGISTERED` event,
the success toast and the optional detail handoff are live. **Branch handoff is complete:** Assign branch is a full
record write with a mandatory branch, no Assign TO and a `BRANCH_ASSIGNED` event; Accept branch assigns the adjuster
from that branch. Branch roles cannot create or move the branch. **Adjuster/clerk transfer is live:** the active
assignment ends as `TRANSFERRED`, a new one opens in the same branch and the stage does not change. Also live: fixed
admin table geometry, a global toast host, short numeric breadcrumbs with a prominent full reference, a reliable Open
documents button and grouped Active sessions. **Admin ADM-0 through
ADM-8 are complete:** the admin area, overview, users/roles, master data, global audit, system operations, integrations,
tenant profile and bulletins are usable, and the committed Playwright flow in CI proves the admin write path, casefile
registration, notice board, audit record and super-only boundary. The queue/TAT cards and Search are now live.
**P5-02 NRIC reveal is live:** one sealed field at a time, permission-gated and audited. **P5-08 monthly claims is
complete:** `/claims` and `/claims/:id` run the group from draft to paid through manager and two payroll steps, with
Sections A/B/C, documents, the PDF report, bookkeeping and history retention. The global bell is live, and the TAT
midnight digest is implemented behind `jobs.tat_alerts.enabled` (default off); the Merimen SFTP connector remains
pending P5-09.
