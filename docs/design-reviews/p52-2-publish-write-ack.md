# Design review — p52-2 Publish asks to accept write tools nobody confirms (ADR-128 §E)

Screens: `agent-publish` (default) · `agent-publish-unconfirmed` (default, rtl, focus) · light + dark · 1440, 1280 (16 shots)
Tool: `agents-shots.spec.ts` on a private port; every PNG opened and looked at.
Behaviour asserted in the same shots: Publish is disabled until the box is ticked (default), the box ticks from the keyboard and enables Publish (focus), and an agent with every write approved shows no checkbox (agent-publish).

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The only accent is the Publish button (the dialog's single primary action) and the checkbox tick and focus ring. |
| 2 | Gradient, glow, blur | pass | None added. The blur behind is the dialog backdrop that every dialog already uses. |
| 3 | Status colours only with a status | pass | The amber banner carries a real warning (write tools run unconfirmed). Nothing else is coloured. |
| 4 | Dark hierarchy | pass | Dark keeps the order title → warning → tick → fields → actions. The banner turns deep amber with light text, not an inverted light banner. |
| 5 | Weights, sizes, caps | pass | Banner title medium, body regular, tool names mono at the badge size. No caps or letter-spacing. |
| 6 | Sentence case | pass | "Some tools act without anyone confirming", "I understand these tools can act without anyone confirming". |
| 7 | Truncation, overlap | pass | The banner body wraps to three lines at 1280 and 1440 with nothing clipped. The checkbox label fits on one line at both widths. |
| 8 | Radii | pass | Banner uses the Banner component's radius; inputs and buttons unchanged. |
| 9 | Shadow on non-floating | pass | Only the dialog floats and has the shadow; the banner is flat. |
| 10 | 4 px grid | pass | `gap-4` between banner and checkbox, `gap-6` between form rows, the same rhythm as the label and notes fields. |
| 11 | Card grids where a list fits | **fail** | The tool names `open_ticket insights_hub` sit on one line separated only by a space, and read as one string, not a list of two tools. |
| 12 | Icon set | pass | The warning icon is the Banner's own; no new icons, no emoji. |
| 13 | Selection and primary action in one second | pass | Publish is visibly disabled (lighter teal) before the tick and full teal after it (focus shot). In dark the difference is subtler, but it is the shared `Button` disabled style used on every screen. |
| 14 | Meaningless space or cramped | **fail** | Same as 11: the two names touch closely enough to look like one token. |
| 15 | RTL | pass | Arabic text right-aligned, the warning icon on the right, the checkbox on the right of its label. Each tool name stays left to right (`dir="ltr"`) inside the right-aligned list. |
| 16 | Names and buttons match §3 | pass | The body names the inspector switch by its exact label "Ask a person before it runs" / «اطلب موافقة شخص قبل التشغيل». Buttons stay "Publish" and "Cancel". |
| 17 | Empty, loading, error, long content | pass | No new data is loaded: the list comes from the draft already in the store. Empty is the existing dialog (`agent-publish`, no warning). The publish error banner is unchanged and renders above. |
| 18 | Focus ring visible | pass | `focus` shot: a teal ring around the checkbox reached by keyboard. |
| 19 | What looks unconsidered | fail | The tool-name line (see 11 and 14). |

Fixes made: each tool name is now a neutral `Badge` (the existing component, `bg-muted`, rounded), with the name in mono and `dir="ltr"` inside it. No new styles or tokens.

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1–10 | | pass | Unchanged from pass 1; the badges use the Badge component's own radius and the existing `gap-2`. |
| 11 | List | pass | `open_ticket` and `insights_hub` are two separate chips with a gap between them, in light, dark and RTL. |
| 12–13 | | pass | Unchanged. |
| 14 | Space | pass | The chips have their own padding and a gap; nothing touches. |
| 15 | RTL | pass | In `rtl-dark-1440`, the chips line up from the right (`insights_hub`, `open_ticket`) and each name reads left to right. |
| 16–18 | | pass | Unchanged. |
| 19 | What looks unconsidered | pass | None found on this pass. The dark disabled button is the shared Button style, and changing it belongs to the design system, not to this task. |

Result: pass (all 19) on pass 2.

Motion: no new animation; the checkbox and banner appear with the dialog. `studio:motion` not needed.
