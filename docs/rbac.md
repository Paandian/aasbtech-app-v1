# RBAC — the rules V4 enforces

V3 has **no central authorisation layer** for casefiles: 203 of 280 endpoints declare no auth middleware, `authJwt` only
guards two user routes, and every casefile action is checked in the browser (`srs/05-rbac-matrix.md#L26`). Those client
guards disagree with the SRS matrix in places. So this file, not V3 code, is the source of truth for V4. It is meant to be
commented on and amended as the client settles each rule.

## 1. What a role can do

A role is a bundle of permissions (`prisma/seed.ts`, `packages/contracts/src/permissions.ts`). Routes check a permission,
never a role name.

| Role              | Bundle in one line                                                 | Casefile visibility |
| ----------------- | ------------------------------------------------------------------ | ------------------- |
| `admin`           | everything except `admin.settings`, `admin.jobs`                   | all                 |
| `super_admin`     | every permission                                                   | all                 |
| `manager`         | clerk bundle + approve + edit + claim review + document delete     | all                 |
| `clerk`           | create, assign, transfer, format, invoice, dispatch, close, cancel | all                 |
| `branchmanager`   | as manager except direct document delete                           | own branch          |
| `branchclerk`     | as clerk                                                           | own branch          |
| `adjuster`        | investigate, own claim, documents                                  | active assignment   |
| `editor`          | edit, documents                                                    | active assignment   |
| `director`        | read all, reports                                                  | all                 |
| `account`         | reports                                                            | none                |
| `payroll_clerk`   | payroll claim review                                               | none                |
| `payroll_manager` | payroll review + pay                                               | none                |

## 2. Row scope comes from the token

`resolveCasefileScope` (`apps/api/src/scope/casefile-scope.ts`):

- `casefile.read.all` → every file in the tenant
- `casefile.read.branch` → files whose `branch_id` is in the user's `user_branch` rows; **no branch → no files**
- `casefile.read.assigned` → files with an active assignment to that user
- no read permission → nothing

Query parameters are never consulted. A branch user can therefore only transfer, edit or accept files inside their branch.

**Detail-Search exception (2026-11-28):** `/casefiles/search`, `/casefiles/search/:id`, `/casefiles/search/export` and
`/documents/:id/final-report-download` are deliberately tenant-wide for every signed-in user, because the result is a
read-only dialog and not the casefile page. Tenant isolation still applies; every normal list, detail, document and
download route keeps the scope above. The scoped Home list and tenant-wide Detail-Search never share result rows or
filters, so a branch user cannot carry the search scope or an advanced filter back to Home.

## 3. Assignee-only actions

`ACCEPT_ASSIGNMENT`, `ACCEPT_EDITING`, `ACCEPT_FORMATTING` require the caller to be the **active holder** of the matching
role on that file. This is enforced twice:

- the available-actions endpoint hides the button from anyone else
- the transition itself answers `403 FORBIDDEN`

An admin cannot accept on someone's behalf, even though they hold the permission — the permission says _what_ may be done,
the assignment says _who_ may do it. (V3 checked the person's role in the browser, not the assignment.)

## 4. Who can be assigned

The picker lists **people whose roles grant the permission the next stage needs**, not people with a role name:

| Assignment | Eligible users                                        | Branch restriction                |
| ---------- | ----------------------------------------------------- | --------------------------------- |
| `ADJUSTER` | `casefile.transition.investigate`                     | the file's branch (`user_branch`) |
| `EDITOR`   | `casefile.transition.edit` — editors **and managers** | none                              |
| `CLERK`    | `casefile.transition.format`                          | the file's branch (`user_branch`) |
| `BRANCH`   | `casefile.assign.adjuster`                            | the branch itself                 |

Branch scoping also applies to the clerk picker: a manager or admin who is not linked to the casefile's branch in
`user_branches` will **not** appear for that file, even though they hold `casefile.transition.format`. User management
must expose that branch link. This is why Paandian (admin/manager, no HQKL link) is absent from casefile `238564`'s
clerk list.

Document delete is narrower than the other management actions: V3 only showed the delete icon for `ADMIN` and `MANAGER`.
V4 keeps that as `document.delete` for `admin`, `super_admin` and `manager`; `branchmanager` is excluded. A
delete-request flow for branch managers/clerk is a deferred V4 feature (see `docs/parity.md`).

Because managers hold `casefile.transition.edit`, they appear in the editor picker; the client can create real `editor`
users and they appear automatically.

## 5. Transfers

`casefile.transfer` is held by `admin`, `manager`, `clerk`, `branchmanager`, `branchclerk`. Branch roles can only reach
their own files because of row scope. Stage gates (from V3 components):

- transfer case — any non-terminal stage
- transfer adjuster — from `ADAC` onward, not `NEW/PEND/BRAC`
- transfer clerk — from `CLERK` onward through `PDISP`

## 6. Editing

`casefile.update` at every active stage; `CASE_EDITED` event records the changed columns. Closed and cancelled files are
not editable.

## Open questions and known gaps

1. **Assign branch has no person.** V3 assigns a _branch_, not a person. `casefile_assignment.user_id` is currently NOT
   NULL, so the dialog still asks for someone. The fix is a nullable user for `BRANCH` rows; then the dialog becomes the V3
   field set (department, classification, branch, insurer, handler, reference, dates, vehicle, state/district, insured,
   comment).
2. **Area of loss is state-dependent — and V3's column name lies.** `regions.branchId` holds a **state** id: all 155
   districts resolve to the 15 states (every Johor district sits under state 1), while casefiles use branches 2..14. V3's
   filter (`assignBranch.vue#L416-L420`, `region.branchId === stateOfLoss`) is therefore correct, and the SRS statement
   "keyed to branchId, not to states" is wrong. V4 now models `district.state_id` with a foreign key to `state`; the edit
   dialog filters Area of loss by State. The ETL no longer creates two phantom branches from region ids. **Resolved.**
3. **Flag model.** V3 has three values (Genuine 1, Suspected Fraud 2, Fraud 3); V4 stores `is_flagged` + a reason string and
   cannot show "Genuine". A `flag` code should replace it.
4. **Account and Director** have no workflow capability; confirm that is still intended.
