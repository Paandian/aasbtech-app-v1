# Claims module - assumptions register (P5-08)

> **Superseded for agreed behaviour.** `docs/claims-v4.md` is now the authoritative claims SRS. This register is kept
> as the record of what was inferred before the owner's walkthrough and what changed; use the SRS for the target flow.

**Purpose.** The first monthly-claims implementation was a V4 reconstruction of the V3 module. The V3 source and
`aasbtech-v3/srs/03-functional-spec/11-claims-v3.md` were the evidence; there was no separate, current client
specification in the repository at that point. This register separates **confirmed from the codebase** from **inferred**
and records what would change if the client requirement differs.

**Data integrity.** Every casefile, claim group, amount and name on the screens is migrated V3 data. No claim data was
fabricated. The live lifecycle check created one scratch group with synthetic B/C rows, drove it to PAID, and deleted it;
its receipt/events cascaded away. NRIC checks used casefiles 192938/192940/192948 and the real sealed values.

## Assumptions that could differ from the client

| #    | Current behaviour                                                                                                                                                  | Basis                                                                       | Confidence | If the client says otherwise                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| C-01 | One group per adjuster per `YYYY-MM`, unique `(adjuster_id, month)`                                                                                                | V3 `claim_monthly` unique key                                               | High       | A group keyed by branch, insurer, or payroll period would change the schema and scope.                       |
| C-02 | Claim month = invoice month (`invoiced_at` / V3 `dateFinal`)                                                                                                       | V3 Section A and decision Q-1                                               | High       | A month based on completion, dispatch or payment date would change Section A and the scheduler.              |
| C-03 | A group is created explicitly and starts at `DRAFT`                                                                                                                | V4 safety change; V3 created `PRE-DRAFT` as a tab side effect               | Medium     | Starting at `PRE-DRAFT`, auto-create, or a single firm-wide month would change the dashboard/create flow.    |
| C-04 | Section A = the adjuster's casefiles invoiced in the month, phases `INVOICING/DISPATCH/CLOSED`, latest `casefile_claim` amounts                                    | V3 `getAdjusterReport`, `dateFinal` + `fileStatus IN (INFI,DISP,PDISP,CLO)` | High       | Different phases, a `claims`-row source, or branch/insurer filters would change the query.                   |
| C-05 | Section A is live while `DRAFT` and frozen into lines on submit                                                                                                    | V4 improvement; V3 drafts derived live every load                           | Medium     | Always-live or always-frozen changes when the snapshot is taken.                                             |
| C-06 | Sections B and C are manual rows; only the owning adjuster edits them, only in draft                                                                               | V3 rows existed; V3 also let management edit                                | Medium     | Management edit rights, different fields, or a template-driven Section C would change the editor and schema. |
| C-07 | Eleven statuses preserved from V3, including `PRE-DRAFT`, `MANAGER_APPROVED`, `PENDING`                                                                            | V3 status vocabulary                                                        | High       | Renamed/merged statuses would change rules, labels and migrated rows.                                        |
| C-08 | Flow: DRAFT → MANAGER_REVIEW → MANAGER_APPROVED → PAYROLL_CLERK_REVIEW → PAYROLL_CLERK_APPROVED → PAYROLL_MANAGER_REVIEW → PAID; QUERIED/REJECTED/PENDING branches | V3 `updateStatus` transition map                                            | Medium     | A different chain (e.g. no intermediate approved state, or one payroll step) is a rules-table change.        |
| C-09 | Owner submits; manager approves/queries/rejects; payroll clerk verifies; payroll manager pays                                                                      | V3 transition map                                                           | High       | Role names are not hard-coded; permissions are. A role remap is a seed change, not a code rewrite.           |
| C-10 | `claim.admin.override` forces any step only with a reason                                                                                                          | V4 requirement 6; V3 let admin force without a reason                       | Medium     | A different override policy changes one permission and one validation.                                       |
| C-11 | Manager and payroll comments/approvers are events, not copied columns; V3 approver metadata stays in `legacy_approval`                                             | V4 audit decision                                                           | Medium     | A report that needs approver columns would add a projection or columns.                                      |
| C-12 | Marking PAID requires an amount and auto-creates `RCP-YYYY-NNNNN`; receipts can be recorded/cancelled with a reason                                                | V3 auto-receipt and `claim_receipts`                                        | Medium     | A finance-system receipt number, part payments, or no auto-receipt would change the payment path.            |
| C-13 | Scope: adjuster own; office/payroll all; branch manager limited to their branches                                                                                  | V3 RBAC helpers, V4 permissions                                             | Medium     | A manager sees only their department, or payroll sees only approved groups, is a scope change.               |
| C-14 | Notes are a single append-only thread visible to every reader                                                                                                      | V3 `monthly_notes`                                                          | Medium     | Separate manager/payroll threads or private notes would change the note model.                               |
| C-15 | No automatic carry-forward yet; migrated `PENDING` groups can be resumed                                                                                           | V3 last-day carry-forward                                                   | Low        | The scheduler and PENDING semantics are the most likely client-specific area.                                |
| C-16 | No attachments upload/download in the UI yet; migrated attachment rows are preserved                                                                               | V3 Section C attachments                                                    | —          | Pending P5-08 remainder.                                                                                     |
| C-17 | No bookkeeping/report screen or claim-form PDF yet                                                                                                                 | V3 `ClaimsBookkeeping`, `claimForm.vue`                                     | —          | Pending P5-08/P5-07; the form is the most output-specific item.                                              |
| C-18 | No development scheduler; transitions are manual                                                                                                                   | V3 five cron jobs                                                           | —          | Pending; timing (1/6/9/13/last day) must be confirmed.                                                       |

## What is deliberately not assumed

- The exact paper form layout, signatures, footer wording and print output.
- The firm's payroll calendar and cut-off time zone.
- Whether managers may edit a submitted group's numbers, or only query.
- Whether a rejected month can be reopened.
- Whether one adjuster can belong to more than one branch/claim group in the same month.

## How to change course cheaply

The implementation is split so a requirement change is local:

- `apps/api/src/claims/rules.ts` — the status machine and who may perform each step.
- `packages/contracts/src/claims.ts` — request/response vocabulary.
- `apps/api/src/claims/section-a.ts` — the Section A derivation rule.
- `apps/api/src/claims/scope.ts` — who sees which group.
- `apps/api/src/claims/{store,commands}.ts` — queries and mutations.
- `apps/web/src/views/Claim{List,Detail}View.vue` — the two screens.

Changing the flow should not require reworking the casefile, document or permission plumbing.
