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
| 15 | RTL fixtures | fail | `agent-build-mcp/rtl-light-1440`: the English description of `insights_list_surfaces` (`dir="auto"`) sits on the right edge of the Arabic interface, and long descriptions were cut by `line-clamp` mid-sentence. |
| 16 | Names and errors | pass | `agent-build-mcp-error`: "The MCP server at insights.example.com failed: it answered 401: check the headers and their secrets", then the fix; the Arabic twin fills the same host and reason. |
| 17 | Empty, loading, error, long content | pass | All four have their own shot; long descriptions clamp to two lines. |
| 18 | Focus ring | pass | No focus shot is added; the controls are the shared Button, Input and native checkbox, which keep their focus ring. |
| 19 | What looks unconsidered | fail | The typewriter-style names (#5) were the first thing that looked out of place beside the rest of the inspector. |

Fixes made:
- #5, #19: tool names use the inspector's sans at `text-small font-medium`, still `dir="ltr"` since they are identifiers.
- #7: the section is called "Server tools" / "أدوات الخادم"; the list keeps "Tools the agent may call" as its accessible name.
- #12: the inspector header now finds a part in the editing candidate when the saved spec does not have it yet, so a new MCP server shows the plug and "MCP server" (and a new HTTP tool its Inputs tab).
- #14: "Load tools" and "Refresh" are disabled while the address has an issue.
- #15: on checking, the right edge is the house rule, not a bug: `chat.css` (p33-3) holds a `dir="auto"` block of user text on an Arabic page's start edge on purpose, and it outranks utilities. The description keeps it. The cut is fixed: descriptions longer than 180 characters are shortened in code with "…" (the agent still reads the whole text), instead of `line-clamp`.
- Found while re-shooting: the canvas pans to the selected node at slightly different moments, so the MCP shots differed between runs. The shots now press "Fit to screen" and wait for the node to stop moving. The "Wait up to" label wrapped at 1280 and the select's text was cut; the label no longer wraps and the default reads "Default (10 s)".
- Added after pass 1 at the coordinator's request, with Eyad's approval: a per-tool "Wait up to" select on each ticked MCP tool, and "Wait for an answer up to" on HTTP tools (ADR-109 §1).

## Pass 2

Re-shot all `agent-build-mcp*` states (28 shots) and ran them twice more with `--repeat-each=2`: 56 passed, so the MCP shots are stable. The whole `agents-shots` suite was updated, because the components panel at 1440 now lists "MCP server" (every `agent-build*` shot at 1440 shows that panel), and then verified twice.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Unchanged from pass 1; the new selects are the shared Select. |
| 2 | Gradient, glow, blur | pass | None. |
| 3 | Status colours only for status | pass | Badges and the error banner only; the wait issue is error text under its select. |
| 4 | Dark hierarchy | pass | `agent-build-mcp/rtl-dark-1440`: name, badge, description, wait select, in that order of weight. |
| 5 | Weights and sizes, no caps | pass | Names in the inspector's sans, `text-small font-medium`. |
| 6 | Sentence case | pass | "Wait up to", "Default (10 s)", "Server tools". |
| 7 | Truncation, clipping | pass | `agent-build-mcp/default-light-1280`: "Server tools" on one line beside Refresh; "Wait up to" and "Default (10 s)" whole. The header row's secret name "INSIGHTS_TO…" is cut by the shared header editor, as for HTTP tools before this change. |
| 8 | Radii | pass | Unchanged. |
| 9 | Shadows | pass | None added. |
| 10 | 4 px grid | pass | The wait row is `gap-x-3 gap-y-1`, on the scale. |
| 11 | Card grids | pass | A list. |
| 12 | One icon set | pass | `agent-build-mcp-new/*`: the plug and "MCP server" in the inspector header. |
| 13 | Selected and primary | pass | Unchanged. |
| 14 | Empty space, cramped controls | pass | `agent-build-mcp-new/default-light-1280`: "Load tools" is disabled while the address is `https://`. |
| 15 | RTL fixtures | pass | `agent-build-mcp/rtl-light-1280`: the Arabic description reads right to left, the English one stays whole on the page's start edge per the p33-3 rule, and the wait select mirrors. |
| 16 | Names and errors | pass | The wait issue says what to do: raise the turn limit in Settings or choose a shorter wait. |
| 17 | States | pass | Empty, loading, error and long content each shot. |
| 18 | Focus ring | pass | Shared controls only. |
| 19 | What looks unconsidered | pass | None left on this pass; the canvas jitter is noted below. |

Result: pass (all 19) on pass 2.

Not covered, and known:
- The HTTP tool's new "Wait for an answer up to" field sits below the fold in `agent-build-tool`, so no shot shows it; it is the shared Field and Select.
- Outside this change: the 1440 canvases of `agent-build`, `agent-build-tool`, `agent-build-run` and `agent-build-model` shift by a sub-pixel from run to run while the machine is busy (two verify runs failed 6 shots each, a different set each time, all canvas-only diffs). The MCP shots avoid it with "Fit to screen"; the older shots were left as they are.
