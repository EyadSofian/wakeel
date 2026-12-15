# p22-1 Studio builder: tree graph, Add component, Architect review

Owner's mockups, 2026-12-11: main agent on top with its parts under it joined by elbow lines, an
outline with coloured dots and an "Add component" button, an Add component dialog with search and
tabs, and a Wakeelk Architect panel that lists "Proposed changes to your agent" with Add per item.

## First pass

| Check | Result | Evidence |
|---|---|---|
| Graph readable at 1440 | fail | one row of six cards fitted the canvas at about half size; card text unreadable |
| Add dialog above the inspector | fail | the inspector's sticky header (z-10) painted over the scrim |
| Search field focus | fail | the global focus ring drew a second box inside the field's own ring |

## After

| Check | Result | Evidence |
|---|---|---|
| Graph layout | pass | `agent-build/default-light-1440`: main agent on top, a column each for specialists, tools and knowledge, elbow lines from a trunk, dashed Add card last |
| Card content | pass | kind label in its category colour, name, two lines, chips for model, approval and what a specialist uses |
| Outline | pass | coloured dots per part, + per group opens Add on that tab, "Add component" pinned at the bottom |
| Add component | pass | `agent-build-add`: search, All / Agents / Tools / Knowledge, grouped rows with tiles; dialog above the inspector |
| Architect review | pass | `agent-build-architect` light and dark: request bubble, three proposed changes with New / Changed, one left out shows "Add", Undo all and Apply changes |
| Arabic text | pass | agent name, request and instructions render right to left inside left-to-right chrome (`dir="auto"`) |
| Dark | pass | `agent-build-architect/default-dark-1280` keeps contrast on chips and the kept state |
| Test screen | pass | the same tree in the Test graph; lit parts still follow the run |
| Tokens only | pass | new classes use spacing, radius, colour and duration tokens; the only number is the edge corner radius passed to React Flow |
