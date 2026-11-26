# Static design mockups

Standalone HTML only. The Vue application is not imported or modified by anything here.

| File                                       | Purpose                                                                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                               | Review landing page linking every artifact                                                                                          |
| `components.html`                          | Component library: buttons, workflow bar, Edit/danger placement, pills, fields, file input, cards, dialogs, timeline, document rows |
| `Design-01/index.html`                     | Quiet hairline variant: Carbon Black primary, white cards, danger zone in the rail                                                  |
| `Design-02/index.html`                     | Operational colour variant: Action Blue primary, tinted card headers, full-width danger strip                                       |
| `Design-03/Design-03-Login.html`           | Corporate combo: sign-in (unchanged for Design 04)                                                                                  |
| `Design-03/Design-03-Casefile.html`        | Corporate combo: casefile queue, V4 pagination                                                                                      |
| `Design-03/Design-03-Casefile-Detail.html` | Corporate combo: casefile detail, New→Closed stage track, case ribbon                                                               |
| `Design-04/Design-04-Casefile.html`        | **Candidate** combo: the final queue (Design 03 list + V4 pagination)                                                               |
| `Design-04/Design-04-Casefile-Detail.html` | **Candidate** combo: Design 03 hero and stage track over the Design 02 body and rail                                                |

Open `HTML/index.html` directly in a browser. Review at 1440px and 390px wide. **Design 04 is the candidate**: Design 03's
corporate header, case ribbon and stage track above Design 02's operational body. The queue is Design 03's final list with
the V4 app's pagination (rows per page, first/previous/next/last, page X of Y). Sign-in is unchanged from Design 03. Once
approved, only Design 04 is ported into `apps/web`.

Brand sources: `Resources/aasb-logo.svg` is the standalone mark used here; `Resources/aasb-logo.d0bf795f.png` is the
full **Associated Adjusters Sdn Bhd (Co. No: 30757-A)** lockup for report and print headers.

The design system and button hierarchy are in `design.md`; the working brief is in `docs/ui-ux.md`.
