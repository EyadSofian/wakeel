# Design review — p43-2 Workspace cards

Studio Build at 1440 × 900 and 1280 × 720, light and dark. Reviewed full-page PNGs in `apps/studio/.shots/workspace-cards` and the Library, Developer, attach, focus, long, empty, loading and error baselines in `apps/studio/tests/__baselines__`. RTL coverage includes the panel and the generated settings dialog with Arabic–English content.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Clipping and overlap | Fail | Putting six choices into one Add component strip left adjacent English and Arabic labels over one another. |
| 13 | Primary action | Fail | At 1280 × 720 the initial one-column Create card dialog extended below the viewport and hid the Publish footer. |
| 19 | Finish | Fail | The workspace destinations competed with the existing filters in the same strip, and the long form used the decorative glass surface. |

The workspace destinations moved into their own two-button strip. The form uses an opaque dialog, a responsive token-sized grid and a scrolling body with its footer in frame. The screenshot assertions use the panel or dialog bounds so incidental canvas panning does not change the comparison. Full-page captures show their placement and surrounding content. The long Arabic fixture then showed a word being clipped in the row, so the title wraps and the description is shortened between words.

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent and categories | Pass | Accent identifies the focus outline and actionable primary buttons. Card icons stay on the existing TypeTile. |
| 2 | Decoration | Pass | The new dialog is opaque with a simple scrim, and the Library adds no decorative backdrop. |
| 3 | Status colours | Pass | The failure banner is the only new status-coloured region in the error captures. |
| 4 | Dark hierarchy | Pass | Title, helper text, sections and primary controls keep the same positions and visual order in dark mode. |
| 5 | Typography | Pass | Controls and text use Studio's existing title, body and small styles. HTTP and MCP retain their protocol names. |
| 6 | Sentence case | Pass | Create card, Sample data and Publish to workspace use sentence case. |
| 7 | Clipping and overlap | Pass | The two strips fit at both widths, and long titles wrap while the description ends on a word boundary. |
| 8 | Radii | Pass | Chips, fields, rows and modal use their existing shared component radii. |
| 9 | Elevation | Pass | The opaque modal uses modal elevation and the workspace rows sit flat. |
| 10 | Spacing | Pass | Field gutters and panel padding use the same spacing tokens as neighbouring Studio controls. |
| 11 | Density | Pass | The library uses a vertical list with no card grid competing with the graph. |
| 12 | Icons | Pass | Search and tool icons use the existing Lucide set at Studio sizes. |
| 13 | Primary action | Pass | Active Library and Developer tabs are distinct, and the dialog footer shows Publish at 720 px tall. |
| 14 | Use of space | Pass | The connection form pairs short fields and keeps wider descriptions and addresses across both columns. |
| 15 | RTL | Pass | In Arabic the workspace panel mirrors and the mixed Catalogue and BIM text remains readable in the row and generated setting. |
| 16 | Copy and recovery | Pass | The failed library load shows an error with Retry, and configuration errors identify the affected field. |
| 17 | States | Pass | The panel shows dedicated empty, loading, error and long-content states with all surrounding controls in place. |
| 18 | Focus | Pass | The focus capture shows the row outline and the Arabic attach capture shows focus on its generated input. |
| 19 | Finish | Pass | Separating the filters and simplifying the dialog corrected the two visual problems from pass 1. |

## Motion

Opened the Add component panel at normal and reduced motion and inspected the start, midpoint and settled panel frames plus the card dialog's settled frames. The Build motion suite checks the existing timing tokens for the panel and card arrival. Both dialog tests confirm the footer is in view, the open state settles at full opacity and Escape dismisses the dialog.
