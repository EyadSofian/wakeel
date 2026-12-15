# p23-8 Knowledge documents: access, tags and chunk headers (ADR-087 8.22)

Screen: Knowledge → Documents, with a document open. Shots: `knowledge-documents-light` (1440) and
`knowledge-documents-dark` (1280) from `apps/studio/tests/knowledge.spec.ts`, RTL content fixtures
(an Arabic document with Arabic tags and an Arabic group, and an English SharePoint file with two groups).

## First pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation and overlap | fail | The tags line under each title started 16 px before the title, because the ghost button pads its label and the tags did not |
| 8 | Radii | fail | The "Access and tags" panel used `rounded-md` (10, toolbars and popovers). A block beside a table takes the table's 14 (`rounded-lg`) and its surface |
| 19 | Unconsidered element | fail | The same misaligned tags line: it read as a stray caption rather than part of the row |

## After

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The accent appears only on the active tab, the "All knowledge bases" link and the single primary action, Save |
| 2 | Decoration | pass | No gradient, glow or blur; the panel is a flat bordered surface |
| 3 | Status colours | pass | Green only on "Ready"; amber only on a restricted document's access badge. "Everyone" uses the neutral badge |
| 4 | Dark hierarchy | pass | In `knowledge-documents-dark` the panel surface sits one step above the page, and the labels and help text keep their contrast order |
| 5 | Weights and sizes | pass | The title uses the title size, help and tags use small, and badges use micro. Nothing is all caps |
| 6 | Sentence case | pass | "Access and tags", "Who can see it", "Tags", "Save", "Access" |
| 7 | Truncation and overlap | pass | Tags start under the title's first letter (`px-6`, the button's own padding). Nothing is clipped at 1280 |
| 8 | Radii | pass | Panel 14 like the table, inputs 8, badges full |
| 9 | Shadows | pass | No shadow on the panel or table |
| 10 | Spacing | pass | Panel `p-5` and `gap-4`, the fields grid `gap-4`, the same rhythm as the Settings tab's forms |
| 11 | Card grids | pass | Documents stay a table. The access editor is one form, not cards |
| 12 | Icons | pass | No new icons, no emoji |
| 13 | Selection and primary action | pass | The open document's title heads the preview. Save is the only filled button |
| 14 | Empty space and cramping | pass | The two fields share the width, and their help text fits on one line at 1280 and 1440 |
| 15 | RTL | pass | Arabic tags, group and chunk header render right to left (`dir="auto"`) inside left-to-right chrome. The mixed "(returns policy)" header keeps its parentheses. The spec asserts `direction: rtl` on the tags field |
| 16 | Names and errors | pass | A failed save shows the API's problem (what happened and the fix) through `ProblemBanner`. A SharePoint document says "SharePoint sets these on every sync. Change them in SharePoint." and its fields are read-only |
| 17 | States | pass | Empty, loading and error states of the documents table are unchanged and already covered by the spec's other shots. While saving, the button reads "Saving" and is disabled |
| 18 | Focus ring | n/a | No element has focus in this shot; the inputs use the design system's `Input`, which carries the standard ring |
| 19 | Unconsidered element | pass | None found on the second pass |
