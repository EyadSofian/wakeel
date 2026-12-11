# ADR-083 — An agent's own icon and colour

**Status:** accepted (Eyad, 2026-12-11: the sidebar icons look old and "there is no way for me to choose other icons")

**Changes:** `AgentSpec` (ADR-079 §2) gains an optional `appearance`; the agents list returns it. Sits on ADR-080's sidebar and ADR-082's light-means-working rule.

## Context

Every agent showed the same robot in a colour derived from its id. A workspace with several agents (sales, HR, support) could not tell them apart at a glance, and the owner had no say in how the agent looks.

## Decision

- `AgentSpec.appearance = { icon, color }`, optional. `icon` is one of 16 names (`AGENT_ICONS`: robot, headset, storefront, graduation-cap, briefcase, stethoscope, house-line, car, airplane, shopping-bag, chat-circle, lightning, buildings, bank, wrench, heart), drawn with Phosphor (MIT, already a dependency). `color` is one of the six category colours (`AGENT_COLORS`), so every choice already passes the contrast check in light and dark.
- The model never reads it, and it does not change what the agent can do. It is saved with the draft and published with the version like the rest of the spec.
- Without it, an agent keeps its old look (the robot, colour from the id), so no stored spec changes.
- The same face appears on the home cards and list, at the top of the sidebar's agent section, on the graph's main node, in the inspector header and outline, and beside the agent's replies in the test chat.
- Picker: two radio groups (icon grid, colour swatches) in the agent's inspector, keyboard first.
- Sidebar: the active page gets the accent tint, a duotone icon and a 2 px marker on the start edge. There is no glow on idle navigation (ADR-082).
- Test chat: while the agent answers, its tile carries the travelling light, and a line says what it is doing, from the run's own events (`liveStatus`: Thinking, Writing, Using a tool, Searched a knowledge base). The composer is the floating glass pill of ADR-033.

## Consequences

Free-form icons and uploaded pictures are out of scope: a fixed set keeps the look coherent and needs no storage or moderation. Adding an icon means adding a name to `AGENT_ICONS` and its glyph in `apps/studio/src/agents/appearance.tsx`.
