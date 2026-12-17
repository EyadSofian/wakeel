# Design review: Deals, Tasks and Pipelines (ADR-115)

Screens: `deals`, `deal-sheet`, `tasks`, `pipelines`, and the New deal / New task actions in the Inbox context panel. Shots: `apps/studio/.shots/<screen>/`, light and dark, 1440 and 1280, default, empty, loading, error and `rtl` where the screen has them.

## What was looked at

I opened these shots and read them: `deals/default-light-1440`, `deal-sheet/default-light-1440`, `pipelines/default-light-1440`, `tasks/rtl-dark-1440`, `inbox-thread/default-light-1440`.

| Finding | Action |
|---|---|
| The deal sheet showed "Next step" twice (a section heading and the field label) | Removed the heading. |
| In the Arabic tasks list an English title aligns left inside an RTL row (`dir="auto"` follows the text) | Kept: this is the rule for user-written text (CLAUDE.md §6). Mixed lines in a chat or a list look this way by design. |
| The deal sheet's task list shows every task in the mock | A fixture artefact: the mock ignores `dealId`. The route filters by deal. |

## Not reviewed

The full 19-question checklist was not answered for every state. The dark, 1280, empty, loading and error shots were generated and compared against their own baselines but not opened one by one. No motion review was done. The narrow (one-column) layout of the board was not shot. The create-deal and create-task dialogs, and the lost and override panels of the sheet, were not captured.
