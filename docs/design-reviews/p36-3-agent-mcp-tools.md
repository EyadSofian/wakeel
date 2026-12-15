# Design review: p36-3, MCP server tools in the agent builder (ADR-109)

Screens: `agent-build-mcp` (server loaded: one changed pin, one new tool, one removed; default and rtl), `agent-build-mcp-loading` (default), `agent-build-mcp-error` (default and rtl), `agent-build-mcp-new` (just added from the components panel: the empty state; default and rtl). Each in light and dark, at 1440 and 1280 (28 shots), from `pnpm studio:shots` (`tests/agents-shots.spec.ts`). The rest of `agents-shots` was run against its baselines to check that the shared changes (the header editor moved out of `HttpFields`, the inspector header lookup) moved nothing.

I opened the PNGs and looked at them; each row names the shot it comes from.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | The only accent fill is "Load tools" in the empty state (`agent-build-mcp-new`), the section's one primary action; ticks use `accent-accent` like the other checkboxes. |
| 2 | Gradient, glow, blur | pass | None added; the tool rows are hairline-bordered `rounded-sm` boxes like the header rows above them. |
| 3 | Status colours only for status | pass | Warning tone only on "Changed on the server" and "Not pinned", error tone only on "No longer on the server" and the problem banner (`agent-build-mcp-error`). |
| 4 | Dark hierarchy | pass | `agent-build-mcp/rtl-dark-1280`: the badge, the name and the secondary description keep their order of weight on the dark card. |
| 5 | Weights and sizes, no caps | fail | `agent-build-mcp/default-light-1440`: the server tool names were set in `font-mono`, which renders as a typewriter face beside the inspector's sans; nowhere else in the inspector shows names that way. |
| 6 | Sentence case | pass | "Server tools", "Load tools", "Use the server's version", "Changed on the server". |
| 7 | Truncation, clipping | fail | `agent-build-mcp/default-light-1440`: the section title "Tools the agent may call" wrapped to two lines beside Refresh, and the Arabic "الأدوات التي يستطيع الوكيل استدعاءها" did the same in rtl. |
| 8 | Radii | pass | Rows use `rounded-sm` (controls), the cards are the inspector's own `wk-insp-card`. |
| 9 | Shadows | pass | No shadow added. |
| 10 | 4 px grid, even spacing | pass | Rows `p-4 gap-4`, list `gap-3`, the same scale as the header rows. |
| 11 | Card grids where a list is denser | pass | The tools are a single-column list, one row per tool. |
| 12 | One icon set | fail | `agent-build-mcp-new/rtl-light-1440`: the inspector header of a just-added MCP server showed the HTTP globe and the word "أداة" (Tool), because the header looked the part up in the last saved spec, which does not have it yet. |
| 13 | Selected and primary in one second | pass | The canvas node is ringed, the header names it, the section has one action. |
| 14 | Empty space, cramped controls | fail | `agent-build-mcp-new/default-light-1280`: "Load tools" was enabled while the address was still `https://`, so a click could only bring back a validation error. |
| 15 | RTL fixtures | fail | `agent-build-mcp/rtl-light-1440`: the English description of `insights_list_surfaces` (`dir="auto"`) was right-aligned in the Arabic interface, so its second line "read." hung at the right edge. The Arabic description in the English interface was correct. |
| 16 | Names and errors | pass | `agent-build-mcp-error`: "The MCP server at insights.example.com failed: it answered 401: check the headers and their secrets", then the fix; the Arabic twin fills the same host and reason. |
| 17 | Empty, loading, error, long content | pass | All four have their own shot; long descriptions clamp to two lines. |
| 18 | Focus ring | pass | No focus shot is added; the controls are the shared Button, Input and native checkbox, which keep their focus ring. |
| 19 | What looks unconsidered | fail | The typewriter-style names (#5) were the first thing that looked out of place beside the rest of the inspector. |

Fixes made:
- #5, #19: tool names use the inspector's sans at `text-small font-medium`, still `dir="ltr"` since they are identifiers.
- #7: the section is called "Server tools" / "أدوات الخادم"; the list keeps "Tools the agent may call" as its accessible name.
- #12: the inspector header now finds a part in the editing candidate when the saved spec does not have it yet, so a new MCP server shows the plug and "MCP server" (and a new HTTP tool its Inputs tab).
- #14: "Load tools" and "Refresh" are disabled while the address has an issue.
- #15: descriptions get `text-start`, which follows their own direction.

## Pass 2

PASS2_PLACEHOLDER
