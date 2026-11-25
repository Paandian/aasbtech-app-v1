# Static design mockups

Standalone HTML only. The Vue application is not imported or modified by anything here.

| File                             | Purpose                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                     | Review landing page linking every artifact                                                                                          |
| `components.html`                | Component library: buttons, workflow bar, Edit/danger placement, pills, fields, file input, cards, dialogs, timeline, document rows |
| `Design-01/index.html`           | Quiet hairline variant: Carbon Black primary, white cards, danger zone in the rail                                                  |
| `Design-02/index.html`           | Operational colour variant: Action Blue primary, tinted card headers, full-width danger strip                                       |
| `Design-03-Login.html`           | Candidate corporate combo: sign-in                                                                                                  |
| `Design-03-Casefile.html`        | Candidate corporate combo: casefile queue                                                                                           |
| `Design-03-Casefile-Detail.html` | Candidate corporate combo: casefile detail, New→Closed stage track, case ribbon                                                     |

Open `HTML/index.html` directly in a browser. Review at 1440px and 390px wide. The likely final direction is Design
02's operational colour structure with selected Design 03 elements (corporate palette, full logo, New→Closed stage
track, case ribbon); confirm the mix before porting. Once chosen, only that direction is ported into `apps/web`.

Brand sources: `Resources/aasb-logo.svg` is the standalone mark used here; `Resources/aasb-logo.d0bf795f.png` is the
full **Associated Adjusters Sdn Bhd (Co. No: 30757-A)** lockup for report and print headers.

The design system and button hierarchy are in `design.md`; the working brief is in `docs/ui-ux.md`.
