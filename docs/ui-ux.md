# UI/UX redesign — working notes

**Status:** document upload/delete is functionally complete (V3 parity; the upload confirmation is a deferred V4
enhancement). The next phase is static HTML mockups, with **no changes to the Vue pages** until a direction is chosen.

## Problems to solve

- The casefile detail page is too white. Colour should come from buttons, cards, status pills, section headers and
  action areas — **not** from tinting the page background or adding aura effects.
- Workflow transition buttons are small hairline buttons and are hard to find.
- **Edit casefile** and **Cancel casefile** sit among the transitions but carry different risk. They need their own
  hierarchy and placement.
- The casefile detail page needs the largest makeover; the list/detail shell can follow once the component language is
  settled.

## Button hierarchy

| Intent | Treatment | Placement |
|---|---|---|
| The one next workflow action | Filled primary button, explicit verb (e.g. “Assign editor”) | Workflow card, first position |
| Other available transitions | Secondary buttons in a “More actions” menu or compact row | Workflow card, below the primary |
| Edit casefile | **Warning** (amber), outline or soft-filled; label “Edit details” | Case-details toolbar, separate from workflow |
| Cancel casefile | **Danger** (red), outline; label “Cancel casefile” | Danger zone at the bottom/rail or overflow menu, with confirmation and reason |
| Destructive document delete | Danger text/outline in the document row | Documents card, admin/manager only |

The workflow card should show the current stage, the recommended next action, and a clear “More actions” affordance.
Edit and Cancel must not be visually mixed with the transition buttons.

## Mockup locations

```
HTML/
  components.html        button, field, select, file input, pill, card, dialog and action-bar variants
  Design-01/index.html   conservative casefile-detail layout
  Design-02/index.html   bolder colour treatment, same information architecture
```

- Use the existing design tokens as the starting point (`apps/web/src/styles/tokens.css`); there is no `design.md`
  yet.
- Each mockup is standalone, desktop-first, and readable at a laptop width. No Vue imports and no router.
- Design-01 and Design-02 must present the **same information and actions** so they can be compared fairly.
- The component gallery is the reference for porting the chosen design back into Vue.

## Casefile detail content order to mock up

1. Header: reference, stage pill, vehicle, insured, branch, flags.
2. Workflow card: current position, primary next action, secondary actions, last event.
3. Case-details card: facts and an **Edit details** warning button.
4. Documents card: grouped by the four sections, upload/download/delete.
5. Claims card and assignment timeline.
6. Danger zone: Cancel casefile, with confirmation and reason.
7. Comments/audit when those slices land.

## Process

1. Build the component gallery and both design variants as static HTML.
2. Review in the browser; pick or merge one direction.
3. Port the chosen tokens/layout/components into the Vue pages in a separate change.
4. Keep the deferred V4-only features (delete-request notifications, personal notification bell, admin/super-admin
   dashboards) out of the first redesign; they get their own screens later.
