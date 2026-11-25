# V3 parity checklist

A living diff between what V3 does and what V4 does, **per screen**. The SRS is the source of truth for V3 behaviour; this
file only records where V4 stands. When a slice ships, update its table.

Status legend: **Done** · **Partial** (some of it works) · **Deferred** (named phase/task) · **Changed** (deliberate, with
a decision reference).

## Casefile list (V3 Home)

| V3 behaviour                                                                        | V3 evidence                                                          | V4 status                                                                                                  |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Lists **active** files only; `CLO`/`CANC` are the archive                           | `srs/03-functional-spec/04-casefile-lifecycle.md#L48`                | **Done** — the list sends `archived=false` by default; the Archive toggle switches to the closed set       |
| Server-side pagination                                                              | same                                                                 | **Done** — 25/page, `page`/`page_size`, total count                                                        |
| Full AASB reference in the row                                                      | `client:src/views/detail/CaseDetail.vue#L15`                         | **Done** — `AA/TPBI/BI/236982/26/KL`, built server-side                                                    |
| **TAT-due files sorted first**                                                      | `04-casefile-lifecycle.md#L48`; `client:src/views/cases/MyTasks.vue` | **Deferred** — P5-05. Needs `tat_threshold` (migrated, effective-dated) joined on insurer × classification |
| **TAT-due row colouring**                                                           | same                                                                 | **Deferred** — P5-05, same data                                                                            |
| Advanced filters: branch, insurer, department, classification, date range, adjuster | `client:src/views/search/AdvancedSearch.vue`                         | **Partial** — phase (multi-select), free text, archive. The rest needs a reference-data endpoint (P5-05)   |
| Vehicle shown upper-case                                                            | V3 templates (`vehicleNo.toUpperCase()`)                             | **Done**                                                                                                   |
| Dates `DD/MM/YYYY`                                                                  | V3 moment formatting                                                 | **Done**                                                                                                   |

## Welcome / overdue alerts

| V3 behaviour                                                                     | V3 evidence                                      | V4 status                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overdue alerts panel on the welcome screen (`overdue-alerts`)                    | `client:src/components/overdue/OverdueAlert.vue` | **Deferred** — dashboard slice (P5-10 notification bell; reports P5-07)                                                                                                                |
| Nightly overdue digest email to adjuster + department manager                    | `srs/03-functional-spec/16-email.md#L23`         | **Deferred** — P5-10, outbox is already built (`notification`, `worker`)                                                                                                               |
| User can choose, at login, whether to land on the alert list or the file summary | V3 client preference                             | **Deferred — decision needed.** V4 `setting` is tenant-scoped; a per-user preference needs a `user_setting` table or a user JSON column. Record in `docs/decisions.md` before building |
| TAT compliance reporting (17 reports)                                            | `srs/03-functional-spec/13-compliance.md`        | **Deferred** — P5-07                                                                                                                                                                   |

## Casefile detail

| V3 behaviour                                       | V3 evidence                                     | V4 status                                                                                                                                                                            |
| -------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Full reference in the header                       | `CaseDetail.vue#L15`                            | **Done**                                                                                                                                                                             |
| Sections: task, documents, claims, comments, audit | `CaseDetail.vue#L879-L915`                      | **Partial** — facts, assignments and documents read-only; comments, audit and the action buttons are next                                                                            |
| 23 workflow actions (18 stages)                    | `srs/04-workflow-state-machine.md`              | **Partial** — 20 actions validated server-side through one transactional write path; three transfers are assignment operations. Detail-screen buttons next                           |
| Assignment history (V3 overwrote it)               | SRS `04`, defect WFL-02                         | **Done and improved** — `casefile_assignment` keeps every holder                                                                                                                     |
| Audit tab reconstructed from date columns          | `srs/04-workflow-state-machine.md`              | **Deferred** — P5-06 renders `casefile_event` (already populated by the ETL)                                                                                                         |
| Document list + download                           | `srs/03-functional-spec/09-documents.md`        | **Done (read)** — list with size/date/status; download streams locally or hands off to Nginx; no-hash rows read "file unavailable" (decision 28). Upload/delete with the write slice |
| NRIC visible to authorised users                   | V3 stored plaintext                             | **Changed** — sealed at rest; the API returns `*_nric_on_file` only until the decrypt permission lands (P5-02)                                                                       |
| Print/acknowledgement letter, claim form           | `client:src/components/pdf/acknowledgement.vue` | **Deferred** — P5-07; G10 compares byte-for-byte                                                                                                                                     |

## How to use this file

- You do **not** need to re-check every V3 screen by hand. Each slice ends with its table updated here, so the diff is
  reviewable in one page.
- Anything marked **Deferred** names the phase and task id; if a deferred item is more urgent than its slot, say so and
  the order changes.
- Anything marked **Changed** has a decision number in `docs/decisions.md` explaining why and what it costs to reverse.
