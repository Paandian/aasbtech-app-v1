# UI/UX redesign — working notes

**Status:** document upload/delete is functionally complete (V3 parity; the upload confirmation is a deferred V4
enhancement). The static mockups and the design system are built; **no Vue pages are touched** until the direction is
confirmed. **Design-03 is the candidate:** `HTML/Design-03-Login.html`, `HTML/Design-03-Casefile.html`,
`HTML/Design-03-Casefile-Detail.html`. Start at `HTML/index.html`. Design 03 takes the corporate AASB Blue `#0d4e95`
and AASB Green `#069349` from the supplied logo, adds a New→Closed stage track (Closed in green) and replaces the
metadata bar with a case ribbon of labelled icon tiles. Design 01 and 02 stay for comparison; only the chosen
direction is ported.

**Likely final direction (to confirm):** the operational colour structure of **Design 02** as the base, with selected
**Design 03** elements — the AASB corporate palette, full company logo, New→Closed stage track and case ribbon. No Vue
port starts until the project lead confirms the mix.

## Problems to solve

- The casefile detail page is too white. Colour should come from buttons, cards, status pills, section headers and
  action areas — **not** from tinting the page background or adding aura effects.
- Workflow transition buttons are small hairline buttons and are hard to find.
- **Edit casefile** and **Cancel casefile** sit among the transitions but carry different risk. They need their own
  hierarchy and placement.
- The casefile detail page needs the largest makeover; the list/detail shell can follow once the component language is
  settled.

## Button hierarchy

| Intent                       | Treatment                                                         | Placement                                                                     |
| ---------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| The one next workflow action | Filled primary button, explicit verb (e.g. “Assign editor”)       | Workflow card, first position                                                 |
| Other available transitions  | Secondary buttons in a “More actions” menu or compact row         | Workflow card, below the primary                                              |
| Edit casefile                | **Warning** (amber), outline or soft-filled; label “Edit details” | Case-details toolbar, separate from workflow                                  |
| Cancel casefile              | **Danger** (red), outline; label “Cancel casefile”                | Danger zone at the bottom/rail or overflow menu, with confirmation and reason |
| Destructive document delete  | Danger text/outline in the document row                           | Documents card, admin/manager only                                            |

The workflow card should show the current stage, the recommended next action, and a clear “More actions” affordance.
Edit and Cancel must not be visually mixed with the transition buttons.

## Mockup locations

```
HTML/
  index.html                    review landing page
  components.html               button, field, stage-track, pill, card, dialog and action-bar variants
  Design-01/index.html          conservative casefile-detail layout
  Design-02/index.html          bolder colour treatment, same information architecture
  Design-03-Login.html          corporate sign-in
  Design-03-Casefile.html       corporate casefile queue
  Design-03-Casefile-Detail.html corporate casefile detail
  assets/                       tokens, shared component CSS, the AASB mark
```

- Brand sources: `Resources/aasb-logo.svg` is the standalone mark used in the mockups;
  `Resources/aasb-logo.d0bf795f.png` is the full **Associated Adjusters Sdn Bhd (Co. No: 30757-A)** lockup for future
  print/document headers.
- The durable system is **`design.md`**, adapted from `Resources/interfere-design-md-full.md`: Paper, hairlines and
  Inter, plus AASB semantic roles, AA-adjusted greys and a 12px functional-label floor.
- Each mockup is standalone, desktop-first, and readable at a laptop width. No Vue imports and no router.
- Design-01 and Design-02 present the **same information and actions** so they can be compared fairly; Design 03
  adds the corporate palette, stage track and case ribbon.
- The component gallery is the reference for porting the chosen design back into Vue.
- Mockups use duplicated `assets/` copies because the in-app preview blocks parent-folder stylesheet links.

## Casefile detail content order to mock up

1. Header: reference, stage pill, vehicle, insured, branch, flags.
2. Workflow card: current position, primary next action, secondary actions, last event.
3. Case-details card: facts and an **Edit details** warning button.
4. Documents card: grouped by the four sections, upload/download/delete.
5. Claims card and assignment timeline.
6. Danger zone: Cancel casefile, with confirmation and reason.
7. Comments/audit when those slices land.

## Process

1. **Done:** component gallery, Design 01 and 02, and the Design 03 corporate combo as static HTML.
2. Review in the browser; confirm the likely Design 02 base + Design 03 elements mix.
3. Port the chosen tokens/layout/components into the Vue pages in a separate change.
4. Keep the deferred V4-only features (delete-request notifications, personal notification bell, admin/super-admin
   dashboards) out of the first redesign; they get their own screens later.
