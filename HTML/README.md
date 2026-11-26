# Static design mockups

Standalone HTML only. The Vue application is not imported or modified by anything here.

| File                                       | Purpose                                                                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                               | Review landing page linking every artifact                                                                                          |
| `components.html`                          | Component library: buttons, workflow bar, Edit/danger placement, pills, fields, file input, cards, dialogs, timeline, document rows |
| `Design-01/index.html`                     | Quiet hairline variant: Carbon Black primary, white cards, danger zone in the rail                                                  |
| `Design-02/index.html`                     | Operational colour variant: Action Blue primary, tinted card headers, full-width danger strip                                       |
| `Design-03/Design-03-Login.html`           | Corporate combo: sign-in                                                                                                            |
| `Design-03/Design-03-Casefile.html`        | Corporate combo: casefile queue, V4 pagination                                                                                      |
| `Design-03/Design-03-Casefile-Detail.html` | Corporate combo: casefile detail, New→Closed stage track, case ribbon                                                               |
| `Design-04/Design-04-Casefile.html`        | Approved base: the approved queue (Design 03 list + V4 pagination)                                                                  |
| `Design-04/Design-04-Casefile-Detail.html` | Approved base: Design 03 hero and stage track over the Design 02 body and rail                                                      |
| `Design-05/Design-05-Casefile.html`        | **Final:** whole-row queue, no Documents/avatar, every field sortable, V4 pager                                                     |
| `Design-05/Design-05-Casefile-Detail.html` | **Final:** four collapsible case sub-cards, every card collapses from its header                                                    |

Open `HTML/index.html` directly in a browser. Review at 1440px and 390px wide. **Design 05 is the final reference**; it is
the approved Design 04 plus the agreed refinements:

- **Brand.** The header is the text wordmark **ADJors** with the tagline _Adjusters Online Reporting System_ — no logo
  mark. **Associated Adjusters (AASB)** appears with its logo and “Licensed Loss Adjusters & Investigators” at the
  bottom-left of the app footer. **Merit Techlab** sits at the bottom-right as “Built by” plus its logo, linked to
  `merit.edu.my/tech`. There is no Design-05 sign-in mockup: the Vue sign-in page stays and receives the same text
  header, AASB bottom-left and Merit bottom-right.
- **Casefile list.** The Documents column and the adjuster avatar are gone. The whole row opens the file: the reference
  stays a real link and is stretched across the row with a pseudo-element, so keyboard focus, middle-click and
  open-in-new-tab keep working. Department is folded into the Reference header as a second sort key; the code remains
  visible inside the reference. The demo rows use different departments so the sort is visible.
- **Casefile detail.** “Case details” is split into **Case Information**, **Insured Details**, **Insured Driver
  Details** and **Insurer Details**, using fields that exist on the `casefile` table. Every card — the four sub-cards,
  Documents, Investigation claim, Assignments and Recent activity — is a `<details>`/`<summary>` card that collapses
  from its header row. The Edit button stays inside the Case Information summary and does not toggle the card.

## How the branch / department / insurer sorting is settled

V3 has no dedicated branch, department or insurer columns, but all three are real foreign keys on `casefile`
(`branch_id`, `department_id`, `insurer_id`). The final list keeps every sortable field visible: two fields share a cell,
so that cell’s header exposes both keys:

| Header            | Sort keys             |
| ----------------- | --------------------- |
| Reference         | reference, department |
| Insured / vehicle | insured, vehicle      |
| Insurer / branch  | insurer, branch       |
| Stage             | stage                 |
| Adjuster          | adjuster              |
| Received          | received              |
| Updated (default) | updated               |

- A simple header sorts on click. A composite header exposes both keys, separated by a hairline, and each key sorts on
  its own field.
- The toolbar **Sort** menu lists all ten keys and is the mobile path: below 720px the table becomes one card per file
  and the column headers are hidden.
- For `apps/web`, this is one `sort` query parameter. Extend `SORTABLE` in `apps/api/src/casefiles/store.ts` with the
  relation orderBy keys (`branch.name`, `department.name`, `insurer.name`) and always append `id` as a tiebreaker so
  pagination cannot repeat or skip a row.

Brand sources: `Resources/aasb-logo.svg` is the standalone AASB mark used here; `Resources/aasb-logo.d0bf795f.png` is
the full **Associated Adjusters Sdn Bhd (Co. No: 30757-A)** lockup for report and print headers.
`Resources/Merit-Skills-Academy-Logo-Only-f05822.svg` is copied to `HTML/assets/merit-logo.svg` for the footer.

**`design.md` at the repository root is the single final design specification**, updated after the Vue port. The HTML
files here are the Design-05 visual record; their footer, login and dialog markup is historical. `docs/ui-ux.md` is the
original brief. Where any of them differs from `design.md`, `design.md` wins.
