# p23-3 Arabic interface: English copy keeps its full stop at the end

Found in the p23-2 review: with the Arabic interface, English copy that has no Arabic message yet
(everything outside the auth screens, ADR-066) took the page's right-to-left direction, so the full
stop landed at the start of the line (".you", ".the tool by this name", ".changes data or contacts
someone"). The fix is in `apps/studio/src/styles.css` only and applies only under `dir="rtl"`.

## First pass

| Check | Result | Evidence |
|---|---|---|
| Full stop position | pass | `settings-members/rtl-light-1280`: "…the models its bots use." ends with its full stop |
| Alignment | fail | the same shot: with `unicode-bidi: plaintext` Chrome aligned each English block by its own direction, so "Settings", "Pending invitations", the sidebar group labels and the table headers moved to the left edge of an Arabic page |
| Copy in a label | fail | `agent-build-tool/rtl-light-1440`: the approval toggle's help is a span inside a label, not covered, still ".changes data or contacts someone" |

Fixes: blocks are held on the page's start edge (`text-align: right`) unless they sit in centred or
end-aligned text; the toggle's label and help carry `.wk-text`, which the rule covers.

## Second pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 7 | Truncation and overlap | pass | no line changed length enough to wrap differently; the clipped "Last delivery" dates on `connections/rtl-light-1280` are the same on main |
| 15 | RTL | pass | `settings-members/rtl`, `agent-build-tool/rtl`, `connections/rtl`: Arabic names stay right-to-left, English copy reads left-to-right with its full stop at the end, every block aligned to the right edge |
| 10 | Alignment consistency | pass | headings, descriptions, table headers and cells share the right edge, as on main |
| 17 | States | pass | all 77 RTL shots re-shot (default, empty, loading, error where the screen has them) |
| 19 | Beside Linear or Figma | pass | second pass; remaining issue is translation itself, not layout |

Auth screens (translated) and every left-to-right shot are unchanged: the rule is scoped to
`:root[dir="rtl"]` and has zero specificity.

## Not fixed here
- The Studio outside the auth screens still has no Arabic copy; this makes the English readable in
  the Arabic interface, it does not translate it.
- `connections/rtl`: the Last delivery column clips its dates at the start edge (same on main).
