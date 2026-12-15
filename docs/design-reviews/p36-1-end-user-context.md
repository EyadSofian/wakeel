# Design review: HTTP tool header source (p36-1, ADR-107 §2)

**Screens:** `agent-build-tool-headers`, a new shot that scrolls the HTTP tool inspector to its headers, and `agent-build-tool`, re-shot because its fixture gained a second header.
**Variants:** light and dark · 1440 and 1280 · `default` and `rtl`.

The fixture `open_ticket` has two headers:
- `Authorization` read from the secret `HELPDESK_TOKEN`;
- `X-Customer-Identity` forwarding the signed-in user's credential with the prefix `Bearer `.

**What changed.** A header row had a name, a value and a "Read the value from a secret" checkbox. Each row now has:
- Header name;
- **Value from**: Text you write, A secret, or Signed-in user's credential;
- the field that source needs: the header value, the secret name, or the optional text before the credential;
- a note under the row when the source is the credential.

**Motion:** none added.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | No new accent. The selected node and Publish keep it, and the Value from select is a plain field |
| 2 | Gradients, glows, decoration | pass | None |
| 3 | Status colours | pass | None used |
| 4 | Dark hierarchy | pass | default-dark-1440: the header rows sit on the panel surface with hairline borders, one step as in light |
| 5 | Weights, sizes, caps | pass | Field labels use the shared Field label; the note uses `text-small text-tertiary` like the secret note. No caps |
| 6 | Sentence case | pass | "Value from", "Text you write", "A secret", "Signed-in user's credential" |
| 7 | Truncation and overlap | fail | default-light-1440: in the two-column row the name read "X-Customer-I" and the secret read "HELPDESK_TC" (the second was cut before this change too) |
| 8 | Radii | pass | Shared Input and Select radii |
| 9 | Shadows | pass | None added |
| 10 | Spacing | pass | Rows keep `gap-3` inside and `gap-3` between rows |
| 11 | Identical card grids | pass | Header rows are a list |
| 12 | One icon set | pass | No new icon |
| 13 | Selection and primary action | pass | The tool stays selected on the canvas while its inspector scrolls |
| 14 | Empty space | pass | The inspector fills its column |
| 15 | RTL fixtures | pass | rtl-dark-1280: Arabic labels run right to left, and `X-Customer-Identity`, `HELPDESK_TOKEN` and `Bearer` stay LTR (`dir="ltr"`) |
| 16 | Names and errors | fail | The prefix input had no visible label, only an aria-label, so "Bearer" next to the header name read as the header's value |
| 17 | States | pass | Every source shows its own field; switching the source empties the value, so a secret name never becomes a written header |
| 18 | Focus ring | pass | Shared Field and Select focus styles |
| 19 | Beside Linear or Figma | pass | One select with three named sources reads like a property panel. The checkbox could not express a third choice |

Fixes made:
- 7, 16: the row is now stacked. Each part is a labelled Field at full width: Header name, Value from, then "Header value", "Secret name" or "Text before the credential (optional)". Names are no longer cut, and every input says what it is.

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Unchanged |
| 2 | Gradients, glows, decoration | pass | Unchanged |
| 3 | Status colours | pass | Unchanged |
| 4 | Dark hierarchy | pass | rtl-dark-1280: rows, fields and note keep the light theme's steps |
| 5 | Weights, sizes, caps | pass | Unchanged |
| 6 | Sentence case | pass | Unchanged |
| 7 | Truncation and overlap | pass | rtl-dark-1280: "X-Customer-Identity" and "HELPDESK_TOKEN" are shown whole |
| 8 | Radii | pass | Unchanged |
| 9 | Shadows | pass | Unchanged |
| 10 | Spacing | pass | Labels sit `gap-3` from their fields, the same rhythm as Method and Address above |
| 11 | Identical card grids | pass | Unchanged |
| 12 | One icon set | pass | Unchanged |
| 13 | Selection and primary action | pass | Unchanged |
| 14 | Empty space | pass | Unchanged |
| 15 | RTL fixtures | pass | rtl-dark-1280: "نص قبل بيانات الاعتماد (اختياري)" above an LTR "Bearer"; the Arabic note wraps right to left |
| 16 | Names and errors | pass | Each input has a visible label. The note says what the credential is and that the model never sees it |
| 17 | States | pass | Unchanged |
| 18 | Focus ring | pass | Unchanged |
| 19 | Beside Linear or Figma | pass | Unchanged |

Baselines updated: `agent-build-tool-*` (8) and the new `agent-build-tool-headers-*` (8).
