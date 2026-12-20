# Design review: p52-4, the customer confirms a write (ADR-128 step 2)

Screens: `agent-build-tool-confirm` (new: default, rtl), `agent-build-tool` (re-shot: the switch is now a three-way choice), `agent-publish` and `agent-publish-unconfirmed` (re-shot: new body copy). Light and dark, 1440 and 1280.
Tool: `agents-shots.spec.ts` on a private port. I opened every PNG of `agent-build-tool-confirm` and looked at it.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The only accent is the focus ring on the field being typed in. |
| 2 | Gradient, glow, blur | pass | None. |
| 3 | Status colours only with a status | pass | No new colour. The shield on the open_ticket node is the existing approval mark. |
| 4 | Dark hierarchy | pass | Label, then select, then help, in the same order and weights as the other inspector fields. |
| 5 | Weights, sizes, caps | pass | Field labels medium, help small regular, no caps. |
| 6 | Sentence case | pass | "Before it runs", "The customer confirms", "Question the customer sees". |
| 7 | Truncation, overlap | **fail** | At 1280 the question field was cut off at the bottom of the inspector, and its help text wasn't visible. |
| 8 | Radii | pass | Shared `Select` and `Input`. |
| 9 | Shadow on non-floating | pass | None added. |
| 10 | 4 px grid | pass | Same `Field` rhythm as Name and "When to use it". |
| 11 | Card grids where a list fits | pass | No lists. |
| 12 | Icon set | pass | No new icons. |
| 13 | Primary action in one second | pass | The select shows the current choice. The question field appears only when the customer confirms. |
| 14 | Meaningless space or cramped | **fail** | The help under "Before it runs" ran five lines at 1440, longer than any other field's help. |
| 15 | RTL | pass | Arabic labels right-aligned and the chevron on the left. The typed Arabic question is right-aligned (`dir="auto"`). |
| 16 | Names match §3 | pass | The Publish dialog body names the same field and choice: "Before it runs" / «قبل التشغيل», "The customer confirms" / «يؤكّد العميل». |
| 17 | Empty, loading, error, long | pass | Empty question → the runtime's plain question (tested in `confirm.test.ts`). The field caps at 300 characters, which is the contract's limit. |
| 18 | Focus ring visible | pass | The ring shows on the question field in the default shots. |
| 19 | What looks unconsidered | fail | Items 7 and 14. |

Fixes:
- The help text is shorter: two short sentences in each language.
- The shot scrolls the question's help text into view and blurs the field.

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1–6, 8–13, 15–18 | | pass | Unchanged. |
| 7 | | pass | rtl-light-1280 shows the select, its help, the question field and its help in full. |
| 14 | | pass | The help is three lines at 1280 in Arabic and two at 1440 in English. |
| 19 | | pass | Nothing left. |
