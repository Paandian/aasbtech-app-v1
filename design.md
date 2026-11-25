# AASB Online Reporting — design system

**Surface:** authenticated case-management application (Operate mode).
**Source:** adapted from `Resources/interfere-design-md-full.md`. The quiet Paper / Hairline / Mist foundation, Inter
scale, 8px key buttons and 12px cards are kept. The marketing page's aurora hero and 56px display are not used inside
the app; colour is carried by **actions, status pills, card headers and data**, not the page background.

**Status:** working system for the static mockups in `HTML/`. The Vue pages are not touched until a direction is chosen.

---

## 1. Product truth

|                              |                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Product                      | AASB Online Reporting System: bodily-injury and general-insurance loss adjusting                                     |
| Users                        | Adjusters, editors, clerks, branch managers, managers, administrators; office daylight, long sessions, dense records |
| Core object                  | A casefile in an 18-stage workflow, with documents, an investigation claim, assignments and an audit history         |
| Primary task on this surface | Find the next action, understand the file, upload or download evidence, record a decision                            |
| Success                      | A user can answer “what is this file, what happens next, who holds it” in seconds and act without hunting            |
| Constraint                   | Financial and legal records; destructive actions must be unmistakable and separated                                  |

The interface should feel like a well-made internal tool: calm, exact, dense enough for staff who use it all day.

---

**Accessibility adaptation.** The reference's Ash Gray `#888` and Fog Gray `#bbb` are below AA for small text. AASB uses
`#6b6b6b` and `#767676`, and raises the label ramp from 10px to 12px. Inter remains pinned by the reference; it is the
product's workhorse face, not a decorative choice.

## 2. Visual principles

1. **Paper first.** The page is white. Hierarchy comes from hairlines, 2.4% grey slabs and type, not from tinted
   backgrounds or glow.
2. **Colour does a job.** Blue = primary action / current state. Amber = caution or pending. Tomato = destructive or
   error. Green = complete / healthy. Never use colour as decoration.
3. **One obvious next action.** The current workflow action is a filled button. Everything else is secondary or in a
   menu.
4. **Risk has its own place.** Edit is a warning action in the case-details toolbar. Cancel is a danger action in a
   danger zone. Neither sits among the transition buttons.
5. **Familiar controls, precise details.** Standard buttons, selects, tables and dialogs. Craft lives in spacing,
   wording and state coverage, not novelty.

---

### Corporate direction (Design 03 — candidate)

The supplied AASB logo establishes the brand palette: **AASB Blue `#0D4E95`** and **AASB Green `#069349`**. Design 03
keeps the quiet Paper/hairline foundation but uses these two as the only brand colours:

- Blue: primary action, current/info stage, branch and document icon tiles.
- Green: success, genuine/clear states, **Closed**, and the final close action. `#069349` is the brand dot; text and
  button fills use **AASB Green Ink `#057a3c`** so white labels and green-on-wash labels clear AA.
- Amber and tomato stay semantic warnings/dangers, not brand colours.

The case progression is a horizontal track:

`New → Investigation → Editing → Approval → Formatting → Invoicing → Dispatch → Closed`

Completed steps carry their own stage colour; the current step is filled and ringed; the final **Closed** dot and label
are green. A stage-aware primary button uses the same colour as the stage it moves into. The **Close casefile** action
must be green, not neutral.

Stage colours, in order: New `#64748b`, Investigation `#0d4e95`, Editing `#4f46e5`, Approval `#b45309`, Formatting
`#0f766e`, Invoicing `#0369a1`, Dispatch `#0d4e95`, Closed `#057a3c` (dot `#069349`).

**Direction status (2026-11-26):** Design 03 is the candidate, but the likely final direction is the operational colour
structure of Design 02 with selected Design 03 elements — corporate AASB palette, full company logo, New→Closed stage
track and case ribbon. Confirm before porting into Vue.

**Brand assets:** `Resources/aasb-logo.svg` is the standalone mark used in the mockups.
`Resources/aasb-logo.d0bf795f.png` is the full **Associated Adjusters Sdn Bhd (Co. No: 30757-A)** lockup
(2008×591) for headers, reports and print; do not stretch or recolour either mark.

## 3. Tokens

### Colour

| Name              | Value     | Token                         | Use                                                              |
| ----------------- | --------- | ----------------------------- | ---------------------------------------------------------------- |
| Paper             | `#ffffff` | `--color-paper`               | Page, cards, white keys                                          |
| Ink               | `#202020` | `--color-ink`                 | Headings, values, button labels                                  |
| Graphite          | `#646464` | `--color-graphite`            | Secondary text, labels, nav                                      |
| Ash Gray          | `#6b6b6b` | `--color-ash-gray`            | Metadata, timestamps, hints (darkened from the reference for AA) |
| Carbon Black      | `#0d0d0d` | `--color-carbon-black`        | Primary button in variant A                                      |
| Mist Panel        | `#f9f9f9` | `--color-mist-panel`          | Summary strips, empty states, icon tiles                         |
| Chip Gray         | `#f1f1f1` | `--color-chip-gray`           | Neutral pills, hover fills                                       |
| Hairline          | `#f0f0f0` | `--color-hairline`            | 1px borders and dividers                                         |
| Signal Blue       | `#0588f0` | `--color-signal-blue`         | Current stage, info states, stage pills                          |
| Action Blue       | `#0369a1` | `--color-primary` (variant B) | Primary action in variant B; white label clears AA               |
| AASB Blue         | `#0d4e95` | `--color-primary` (variant C) | Corporate primary action, branch/document icon tiles             |
| AASB Green        | `#069349` | `--color-accent` (variant C)  | Brand dot, Closed marker, success accents                        |
| AASB Green Ink    | `#057a3c` | `--color-success` (variant C) | Genuine/Closed text, the final green close button (AA on white)  |
| Signal Wash       | `#e6f4fe` | `--color-signal-wash`         | Info pills, tinted card headers                                  |
| Patch Green       | `#30a46c` | `--color-patch-green`         | Success accents                                                  |
| Success Wash      | `#edf8f2` | `--color-success-wash`        | Success pills and cards                                          |
| Regression Tomato | `#e54d2e` | `--color-regression-tomato`   | Error, destructive accent                                        |
| Danger Wash       | `#fdf1ee` | `--color-danger-wash`         | Danger zone, destructive confirmation                            |
| Amber             | `#b45309` | `--color-warning`             | Warning text and icon                                            |
| Amber Wash        | `#fff8ed` | `--color-warning-wash`        | Warning buttons and pending cards                                |
| Fog Gray          | `#767676` | `--color-fog-gray`            | Placeholder and non-essential metadata (darkened for AA)         |
| Pressed Gray      | `#eaeaea` | `--color-pressed-gray`        | Selected segment/row                                             |

**Semantic aliases:** `--color-primary`, `--color-warning`, `--color-warning-strong`, `--color-danger`,
`--color-danger-strong`, `--color-success`, `--color-info`, and their wash variants. Variant B remaps
`--color-primary` to Action Blue `#0369a1`; Signal Blue stays the info/stage accent. Variant C (Design 03) uses AASB
Blue `#0d4e95` as primary and AASB Green `#069349` as accent/success.

### Type

| Role                   | Size / weight                | Token               |
| ---------------------- | ---------------------------- | ------------------- |
| Page title             | 28px / 500, -0.28px          | `--text-heading`    |
| Section/workflow title | 18px / 500, -0.2px           | local               |
| Card title             | 15px / 500                   | `--text-card-title` |
| UI body                | 13px / 400, 1.54             | `--text-ui`         |
| Button / nav           | 13px / 500 or 450            | `--text-nav`        |
| Small data             | 12px / 400–500               | `--text-date`       |
| Label                  | 12px / 500, 0.5px, uppercase | `--text-label`      |
| Code / reference       | 12px mono                    | `--text-code`       |

Family: **Inter** for everything; **JetBrains Mono** for references and amounts. The serif is reserved for the brand
wordmark, echoing the source's Heldane voice.

### Space, shape, elevation

- Base unit 4px. Common gaps: 6, 8, 10, 12, 16, 20, 24, 32.
- Buttons 8px radius, 32px height; small 28px; extra-small 24px.
- Inputs 8px radius, 34px height.
- Cards 12px radius. Panels 16px. Pills 9999px. Keyboard hints 4px.
- Cards use a 1px hairline, no drop shadow. Buttons and small keys use the Hairline Lift shadow. Never stack the two.
- Page max 1244px. Topbar 64px. Content grid `minmax(0, 1fr) 320px`, 24px gap.

### Motion

150–200ms, `cubic-bezier(0.22, 1, 0.36, 1)`, on background, border, colour and transform. No page-load choreography;
state feedback only.

---

## 4. Components

### Buttons — hierarchy is the rule

| Variant      | Look                                                                            | Use                                         |
| ------------ | ------------------------------------------------------------------------------- | ------------------------------------------- |
| Primary      | Carbon Black fill (variant A) or Action Blue `#0369a1` (variant B), Paper label | The one next workflow action                |
| Secondary    | White key, Hairline Lift, Ink label                                             | Other safe actions, Cancel in a dialog      |
| Ghost        | Transparent, Graphite label                                                     | Tertiary actions, row actions               |
| Warning      | Amber wash, amber border, amber-strong label                                    | **Edit details**, caution that changes data |
| Danger       | White with tomato border/text                                                   | **Cancel casefile** trigger                 |
| Danger solid | Tomato fill, white label                                                        | Final delete/cancel inside a confirmation   |
| Link danger  | Text-only tomato                                                                | Document delete in a row                    |
| Disabled     | 44% opacity, no pointer                                                         | Unavailable action                          |
| Loading      | Label + inline spinner, disabled                                                | Request in flight                           |

Button labels are verbs in sentence case: “Assign clerk”, “Edit details”, “Cancel casefile”, “Upload document”. No
“Submit” when a specific verb is available.

### Workflow action bar

A single card, not a row of anonymous hairline buttons.

- Header: “Workflow”, current phase/state pill, one sentence of context.
- One **primary** button for the recommended action (e.g. “Assign clerk”).
- A **More actions** disclosure for the other safe transitions (e.g. transfer, history).
- A quiet line: “Cancel casefile is in the danger zone below.”
- Footer: last event and a link to history.

Do not put Edit or Cancel in this row. Do not show every action at equal weight.

### Case details toolbar

The **Edit details** warning button sits in the case-details card header, not in the workflow. It opens a dialog or
inline editor. The card remains the place where facts are corrected.

### Danger zone

A tomato-washed card at the bottom of the rail (variant A) or full-width below the grid (variant B):

- “Cancel casefile” heading.
- One sentence on the consequence and that the file remains in the archive.
- A **danger outline** button. The confirmation dialog requires a reason (V3 behaviour) and uses a final
  **danger-solid** button.

### Status pills

22px tall, 12px/500, a 5px dot for state. Use: current phase (blue/pending), genuine (green), fraud (tomato), file
unavailable (neutral), overdue (amber). Stage pills use the phase colour; never colour the whole row.

### Cards

- White, 1px hairline, 12px radius, 20px padding.
- Title 15px/500, optional action on the right.
- Variant B may tint only the card header (4–5% wash) and add a 2px accent; the body stays Paper.
- Cards should not float on shadows; the page is flat by design.

### Forms

- Labels above fields, 12px uppercase.
- 34px inputs with a visible border (not only a shadow); focus is a 3px blue ring.
- Error text in tomato below the field; `aria-invalid` on the control.
- File input: a dashed Mist drop zone with the chosen name, size, allowed formats and 25 MB limit.
- Every control has default, hover, focus, disabled, error and loading states.

### Documents

- Four groups in V3 order: Initial, Adjuster Report, Editor's Report, Final Report.
- Group header: title + **Upload** secondary button (only for roles/sections that may upload).
- Row: type icon, document type name (filename on hover), size · date, Download, and Delete (admin/manager only,
  text-danger or overflow).
- Empty state: a quiet line and the upload affordance; not a large illustration.
- Missing bytes: “File unavailable” with a tooltip pointing to decision 28.

### Investigation claim

- Two-column label/amount list for the eight components, total in mono at the bottom.
- A quiet “Captured 27/11/2026 by wp.adjuster” line.
- On completion, the capture dialog groups the eight fields, shows 0.00 as acceptable, and confirms an all-zero
  submission.

### Timeline and activity

Assignments use a 7px dot, role label, person, timestamp, and “active” in green or “ended” in grey. Activity uses the
same rhythm with event text and a mono timestamp. Do not use heavy vertical lines.

### Dialog

White, 16px radius, 20px padding; header with title and close; body with the fields; footer with a secondary Cancel
and a primary/danger confirm. Destructive dialogs require explicit wording and never default to the dangerous action.

---

## 5. Casefile detail composition

1. **Topbar** — brand, primary nav, notification bell, user.
2. **Breadcrumb** — Casefiles / reference.
3. **Page head** — stage pills, reference, title (insured/claim), subtitle (department, classification, insurer).
4. **Summary strip** — vehicle, branch, handler, received, loss date, document count.
5. **Workflow card** — the next action, primary + More actions; no Edit or Cancel.
6. **Main column** — Case details (with Edit details warning), Documents, Investigation claim.
7. **Rail** — Assignments, Activity, Danger zone (Cancel casefile).
8. **Footer** — timezone/storage note.

Variant B keeps this order but moves the danger zone below the grid and tints card headers; the information and action
hierarchy do not change.

---

## 6. Do / Don't

**Do**

- Keep the page Paper white; use Mist only for contained strips and empty states.
- Give the next action the only filled button in the workflow.
- Put Edit in the case-details header with an amber treatment.
- Put Cancel in the danger zone; require a reason.
- Use status pills and card-header washes for colour.
- Use 13px UI text, 15px card titles, 28px page titles, mono for references and money.
- Use familiar controls and cover every state.

**Don't**

- Don't use the aurora gradient or any page background glow inside the app.
- Don't put Edit or Cancel among the transition buttons.
- Don't make every transition a filled button; one primary, the rest secondary/menu.
- Don't use pure black text; Ink is `#202020`.
- Don't use pill-shaped buttons; pills are only statuses and avatars.
- Don't use heavy card shadows or display fonts in UI labels.
- Don't use Signal Blue or Code Crimson as decorative fills; they mark state/action.
- Don't hide destructive actions in a generic “More” menu without a danger label.

---

## 7. Mockups

| File                                  | Purpose                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `HTML/components.html`                | Buttons, fields, file input, pills, cards, dialogs, action bar, danger zone, timeline, table, tokens |
| `HTML/Design-01/index.html`           | Quiet hairline variant: Carbon Black primary, white cards, danger zone in the rail                   |
| `HTML/Design-02/index.html`           | Operational colour variant: Action Blue primary, tinted card headers, full-width danger strip        |
| `HTML/Design-03-Login.html`           | **Candidate:** corporate sign-in with the AASB logo and blue brand panel                             |
| `HTML/Design-03-Casefile.html`        | **Candidate:** casefile queue with stage pills and a green Closed row                                |
| `HTML/Design-03-Casefile-Detail.html` | **Candidate:** improved case ribbon, New→Closed stage track, blue/green actions, danger strip        |

All mockups use the same content and actions. Open them directly in a browser; no build step. Review at 1440px and
390px wide. Once a direction is chosen, port that one direction into `apps/web`; do not port more than one.
