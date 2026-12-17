# Design review — p38-2 sidebar and page scrolling

Scope: the shared dashboard frame (ADR-092 §1). Rail captures cover eight routes in both themes, both directions and both rail widths at 1280×720. Home captures cover default, empty, loading, error and Arabic at 1440×900 and 1280×720.

## Pass 1

The reported Tables screenshot had a visible orange thumb and a dark gap between the active tab and the page. Check 19 failed because the active tab was visibly detached. The rows' thin scrollbar reserved space along their inline-end edge. Check 13 also failed because the intended uninterrupted selected shape was broken.

Fix: hide the scrollbar on the shared dashboard rail and page scroll surfaces while retaining overflow, and enable native smooth scrolling subject to reduced motion. The existing row shape and transition tokens remain in use.

## Pass 2

Inspected Tables full-resolution rail captures in both themes and directions, the 64 rail captures and the 20 home captures. The refreshed rail and home baselines also capture the existing Inbox/CRM navigation from the current main branch. The first comparison of the loading fixture caught a race between route-code loading and the dashboard data skeleton. The home review now waits for the dashboard heading before capturing the data-loading state; all four loading variants were re-shot and verified.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | Pass | Selected rail icon remains turquoise and the orange scrolling stripe is gone. |
| 2 | Decoration | Pass | The frame uses its established solid surfaces and rounded selected shape. |
| 3 | Status | Pass | The rail has no status decoration and the home error uses its existing error banner. |
| 4 | Theme hierarchy | Pass | The active tab connects to the canvas in the light and dark captures. |
| 5 | Type | Pass | Rail labels retain the established font sizes and weights. |
| 6 | Sentence case | Pass | Labels such as Agent settings and This agent use sentence case. |
| 7 | Clipping | Pass | The active row and its labels fit; the lower rail remains scrollable at short heights. |
| 8 | Radius | Pass | The two concave corners meet the rounded content surface on both sides of the active row. |
| 9 | Shadows | Pass | The existing solid corner fill meets the canvas without a gap or added elevation. |
| 10 | Spacing | Pass | Brand, workspace card and navigation icons keep their established start line. |
| 11 | Density | Pass | Navigation remains a compact list and the home retains its existing dashboard widgets. |
| 12 | Icons | Pass | The collapsed and expanded rail use the same Lucide navigation icons. |
| 13 | Selection | Pass | The active tab is immediately identifiable and joined directly to the content. |
| 14 | Space | Pass | The gap at the end edge has disappeared and the page gains the previously reserved scrollbar space. |
| 15 | RTL | Pass | Arabic labels and the selected tab mirror into the right rail, including the upper and lower rounded joins. |
| 16 | Copy | Pass | The existing navigation names and home error guidance remain legible. |
| 17 | States | Pass | Both sizes display the existing loading skeleton, empty dashboard, error banner and populated dashboard. |
| 18 | Focus | Pass | The rail's existing focus-visible outline is retained; keyboard capability is covered by the dashboard motion test. |
| 19 | Overall | Pass | The Tables tab reaches the canvas edge in both themes and directions with no visible scrollbar. |

The motion review checks the selected tab against the canvas edge to within one CSS pixel at a short viewport, real wheel scrolling on the rail and page, smooth programmatic scrolling and the reduced-motion preference. Existing navigation and notch tests cover persistent navigation and the gliding tab. The browser supplies wheel scrolling and smooth-scroll timing.

Motion frames at 0/25/50/75/100% show a continuous tab joining the content as it glides from Team to Settings in LTR and RTL. All 28 targeted motion tests passed, including reduced motion, keyboard focus and the screen entrance.
