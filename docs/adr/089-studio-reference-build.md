# ADR-089 — Build follows the 2026-12-12 reference: components panel, canvas, inspector and test dock

**Status:** accepted (Eyad, 2026-12-12: "موافق على ADR-089")
**Date:** 2026-12-12
**Owner input:** Eyad sent a reference mockup on 2026-12-12 and asked that the Studio's agent screen look like it.
**Supersedes:** ADR-086 §"Navigation" (sidebar rows) and §"Build" (the two-zone layout). ADR-086's motion tokens and its catalogue's "Needs" lines stay.
**Changes:** ADR-080 (sidebar rows), ADR-084 (sidebar groups), design system §2.6 (no new tokens; see "Motion").

## Context

ADR-086 (accepted by Eyad, 2026-12-12) cut Build to two zones: the Architect on the start side, and the graph with an inspector drawer that opens only after a part is clicked. The same day Eyad sent a reference that brings back the zones ADR-086 removed, laid out the way enterprise builders lay them out:

1. a labelled app sidebar with workspace-level pages (Overview, Agents, Knowledge, Tools, Integrations, Conversations, Analytics; then Team, Workspaces, Billing) and the user with their role at the bottom;
2. a top bar: breadcrumb Studio / Agents / *agent* with a Published or Draft badge, "Saved 2 min ago", an outlined Test button, a filled Publish button and a more menu;
3. a closable **Add component** panel: search with a ⌘K hint, filter chips, grouped sections with tinted icon tiles, a one-line description and drag handles;
4. the **canvas**: tabs (Builder, Flows, Knowledge, Tools, Settings), undo and redo, fullscreen, zoom %, a dotted background, a vertical tool strip (select, pan, fit, delete), compact node cards (tile, title, subtitle, run, ⋯), orthogonal edges with labelled branches, and a minimap;
5. a docked **inspector**: the agent's header, tabs Configuration / Inputs / Outputs, Name, a Model select with the provider's logo, Instructions with an expand button, Capabilities toggles (knowledge, tools, memory), and a collapsible Advanced section;
6. a bottom **test dock**: a "Test agent" chat with Chat / Execution trace tabs and Reset, beside an execution trace (step, detail, status, duration).

Parts of the reference have nothing behind them in Wakeelk today:

| Reference | What Wakeelk has |
|---|---|
| Overview, Analytics, Billing pages | No routed screen (`WorkspaceOverview.tsx` exists but is not routed) |
| Workspace-level Knowledge, Tools, Integrations, Conversations | Knowledge, Tables, Connections and Runs exist per agent (`/w/:ws/b/:bot/...`) |
| Condition and Router ("Logic") nodes, Yes/No branches | `packages/agents` runs one main agent that calls specialists and tools; there is no branching node |
| "Odoo" and "Gemini" catalogue items | No native Odoo tool kind; Gemini is not in `models.json` |
| Flows tab | No flows in Studio v2 (ADR-079) |
| Inputs / Outputs for the agent | The agent spec has no input or output schema; tools have an input schema |
| Memory toggle | The runtime always keeps the conversation (LangGraph checkpoint per conversation); there is no switch |
| Run button on a tool card | Tools run only inside a turn; there is no "run this tool" endpoint |
| "Saved 2 min ago" | The store knows when the last save finished |

## Options

**A. Keep ADR-086.** Eyad approved it in the morning; the reference arrived after. Rejected: the reference is the newer instruction.

**B. Match the reference with what exists, leave out what does not (recommended).** Every zone of the reference, in Wakeelk tokens, fed by real data. Items with nothing behind them are hidden, not drawn as dead links or fake nodes. The Architect, which the reference does not show, keeps a place.

**C. Match the reference pixel for pixel**, including Logic nodes, Odoo and Gemini, as placeholders. Rejected: CLAUDE.md §9 ("never fail silently", no fake features) and the task rule "do not fake them".

## Decision

Option B.

### Sidebar

Rows, top to bottom (labels from the reference; each maps to a route that exists):

| Row | Route | Shown when |
|---|---|---|
| Workspace switcher: name and **plan** | — | always |
| Agents | `/w/:ws` | always |
| Knowledge | `/w/:ws/b/:bot/knowledge` | an agent is open |
| Tables (the reference's "Tools": tables are the only tool data with a screen of their own) | `/w/:ws/b/:bot/tables` | an agent is open |
| Integrations | `/w/:ws/b/:bot/connections` | an agent is open |
| Conversations | `/w/:ws/b/:bot/runs` | an agent is open |
| — divider — | | |
| Team | `/w/:ws/settings/members` | always |
| Workspaces | `/w/:ws/agency` | the api has agencies |
| Settings | `/w/:ws/settings/general` | always |
| User: name and **role** | menu: theme, sign out | always |

Overview, Analytics and Billing are left out until they have screens. The collapse chevron moves into the brand row (reference) and the top bar's toggle goes. The open agent's own page list (ADR-086 "Set up / Go live") goes: those pages are the rows above, and Agents stays the active row on Build and Test, which are reached from the agent.

### Top bar

Breadcrumb **Studio / Agents / *agent*** (Agents links to the list), then a **Published** (success) or **Draft** badge. On the end side: the save state as "Saved just now" / "Saved n min ago" (from the time the last save finished, refreshed every 30 s; "Saving…" and the error states as today), a **Test** button that opens the test dock and puts the cursor in its box (a plain secondary button: the reference's teal outline would be a second accented action next to Publish, §2.1), the filled **Publish** button, and a ⋯ menu with Full-screen test (the Test page), Conversations and Integrations.

### Build

```
┌ sidebar ┬ components ┬──────────── canvas ─────────────┬ inspector ┐
│         │  (closable)│ tabs · undo redo · fit · zoom %  │           │
│         │            │ tool strip · cards · minimap     │           │
│         │            ├──────── test dock ───────────────┤           │
│         │            │ Test agent (Chat | Trace) │ Trace│           │
└─────────┴────────────┴──────────────────────────────────┴───────────┘
```

- **Start panel** (`--size-resource-panel`, 272 px; 360 px while the Architect tab is open, so its proposals stay readable), with two tabs in its header: **Components** (the reference's Add component) and **Architect** (ADR-079's Architect, unchanged inside). It closes with its × and reopens from the canvas strip's + button.
  - Components: search with a ⌘K hint (⌘K or Ctrl+K focuses it), chips All / Agents / Tools / Knowledge, sections Agents (Specialist), Knowledge (each knowledge base in the workspace, or "Add documents in Knowledge first"), Tools (HTTP request, Code, Table, Human handoff). Each row: tinted tile, name, one line, drag handle. Click adds the part and selects it; dragging a row onto the canvas does the same (the graph is laid out from the spec, so where it is dropped does not matter). A row that cannot be added yet says why and is disabled. ADR-086's "Needs" line becomes the row's tooltip.
- **Canvas tabs**: **Builder** (the graph), **Knowledge** and **Tools** (the same parts as a list, each row opening the inspector, with an Add button), **Settings** (the agent's conversation settings: greeting, first questions, language, appearance, limits). No Flows tab.
- **Canvas controls**, top end: undo, redo, fit, zoom % (a menu: 50 %, 75 %, 100 %, 125 %, Fit). Fullscreen hides the sidebar, the start panel and the dock until pressed again or Escape.
- **Tool strip**, start side of the canvas, vertical: select, pan (space-drag also pans), fit, add component, remove the selected part (disabled on the main agent).
- **Cards** (`--size-node-compact`, 236 px; the main agent's 48 px wider; 40 px tile, 16 px title, 13 px subtitle): tinted tile, title, subtitle (what kind of part it is), ⋯ menu (Edit, Remove; Remove absent on the main agent). A part's ⋯ shows on hover, focus or selection, so its name has the card's width. The main agent's card also has a **run** button that opens the test dock. No run button on tools (no endpoint). Approval shows as a small shield on the card.
- **Layout**: the main agent on top; its specialists, tools and knowledge in centred rows under it, as many as the canvas holds at 90 % (two or three), joined by orthogonal (step) edges from one trunk; lower rows take their line from the side facing the trunk. Lines are neutral (`--border-strong`); only lines to parts a run used take the accent. No labelled branches: the runtime has none.
- **Zoom**: the cards show at full size. Fitting stays between 90 % and 100 %; what does not fit is reached by panning, with the main agent pinned at the top. The graph refits when a zone opens or closes or a part is added or removed.
- **Minimap**: top end corner, beside the main agent, where no card is when the graph opens (the reference has it bottom end; there it covered cards once the graph was taller than the canvas). Hidden on a canvas under 640 px.
- **Inspector** (`--size-inspector-min`, 320 px, docked, always open, the full height of the screen): shows the main agent when nothing else is selected. Header: tile, name, kind, ⋯ (Remove for parts). Tabs:
  - agent: **Configuration** (Name; Model as a list with each provider's mark (its initial on a quiet tile: Wakeelk ships no third-party logos), only chat models, ADR-088: models outside the plan or unavailable are disabled with the reason, never a key field; Instructions with an expand button that opens a large editor dialog; Capabilities; Advanced, collapsed: summary, thinking, fallback model) and **Conversation** (greeting, first questions, language);
  - tool: **Configuration** and **Inputs** (the input schema, which tools have);
  - specialist and knowledge: Configuration only.
  - No Outputs tab: nothing in the spec describes outputs.
- **Capabilities** rows: *Search knowledge before answering* (a real toggle: `autoRetrieve` on the agent's knowledge; disabled with "Add knowledge first" when there is none), *Tools* (count and an Add button, no toggle: there is no switch for tools in the spec), *Conversation memory* (shown on and locked, "Always on: the agent remembers the conversation").
- **Test dock** (`--size-dock`, 256 px high, under the canvas only, collapsible to its header): the test chat (the Test page's chat, same hook, same emulator API, never billed) with tabs Chat / Execution trace and Reset; beside it, in the dock, the execution trace of the shown run (hidden when the dock is under 560 px wide; the Execution trace tab shows it): one row per step from `run-timeline.ts` (the real run events), with a green check, a red error or a spinner, the detail and the duration. The graph lights the working part, as on the Test page.
- **Undo and redo**: the agent store keeps the last 50 drafts (edits, adds, removals and Architect changes); undo and redo replace the candidate and save as any edit does. Typing in one field within 800 ms is one step. ⌘Z / ⌘⇧Z when focus is not in a text field.

### Proposed for later (needs runtime or registry work; not built)

- **Condition / Router nodes** with labelled branches: needs a branching node in `packages/agents` (`compile.ts`) and a spec field.
- **Native Odoo tool** (read and write records): needs a tool kind and an egress-backed client; today an HTTP tool covers it.
- **Gemini models**: need registry entries and a platform key (ADR-088).
- **Overview, Analytics, Billing** pages, and workspace-level Knowledge, Tools, Integrations and Conversations lists.
- **Run a single tool** from its card: needs a tool-test endpoint.

### Tokens

Sizes only (§2.3): `--size-node-compact` 236 px, `--size-dock` 256 px, `--size-minimap-w` 120 px, `--size-minimap-h` 80 px.

### Motion

No new motion tokens. Cards keep ADR-086's `build.each` cascade; the start panel slides in from the start edge by `--motion-rise-card` over `drawer`; reduced motion is the 80 ms opacity change with no travel.

## Consequences

- Build shows four zones again at 1440: sidebar 248, panel 272, inspector 320, leaving about 600 px for the canvas. Cards stay at 90–100 %; a larger agent pans, and the minimap shows where the view is. At 1280 the start panel starts closed, and with it open the canvas tabs show icons only.
- The Test page stays for a full-screen test; Build's dock uses the same hook, so the two cannot drift.
- The sidebar's agent groups go; Build and Test are reached from the agent list, the breadcrumb and the Test button.
- Screenshot baselines for every screen change (sidebar on all of them).
- If Eyad rejects this ADR, ADR-086 stays and the build PR stacked on this one is closed.
