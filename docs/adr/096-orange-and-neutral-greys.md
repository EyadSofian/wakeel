# ADR-096: Orange as the secondary brand colour, and neutral greys

**Status:** proposed (2026-12-13). Waits for Eyad's written OK.
**Owner input:** Eyad, 2026-12-13:
- "We don't use our whole palette."
- The logo's orange (`--brand-orange`, #ec4d25) is almost unused.
- The greys read lilac.

**Changes:** ADR-080's neutral scale and ADR-092's plan-card surface. ADR-017's other pairs stay as they are.
**Applies to:** the Studio, the Back Office and the public site. All three import `packages/ui/src/tokens.css`, so one file changes all three.

## Context

- **The greys:** ADR-080 called its scale "true neutrals", but the values were Tailwind's zinc (#71717a, #a1a1aa, #f4f4f5 …). Zinc carries a little blue-violet. Next to the brand's own greys (#cdcdcf, #939599 and the #fafafa off-white) it reads lilac. The shadows, the scrim and the glass surfaces used the same tint (oklch hue 275).
- **The orange:** it is in the logo and in the old `--semantic-accent`, but the product used it only for the "tool" node category. The public site used it in a few places, without a rule.

## Options

1. **Keep turquoise alone.** This is the simplest option, but it does not answer the request, and the logo's second colour stays absent from the product.
2. **Orange as a second accent on buttons and links.** This would compete with turquoise for "act here", which design system §2.1 forbids (one accent). Orange is also close to error red (hue 35 against 27).
3. **Orange as a highlight, with fixed places and fixed limits.** *(Recommended.)*

## Decision

### Neutral greys
- Every step of `--neutral-*` keeps its lightness and loses its tint (equal red, green and blue). For example, #71717a becomes #727272 and #f4f4f5 becomes #f4f4f4.
- Shadows, the scrim, the glass surfaces and the "flow" node category lose their hue too (oklch chroma 0).
- Lightness is unchanged, so every existing contrast pair holds (`pnpm ui:contrast`).
- The brand greys (#cdcdcf, #939599, #fafafa) stay the anchors they were.

### Orange: the highlight
**New tokens:**

| Token | Light | Dark |
|---|---|---|
| `--highlight` | `--brand-orange` | `--brand-orange` |
| `--highlight-subtle` | orange 12% on white | orange 16% on neutral-900 |
| `--highlight-border` | orange 38% on light grey | orange 48% on neutral-700 |
| `--highlight-text` | orange 70% with ink (6.4:1 on white) | orange 85% with white |
| `--text-on-highlight` | ink (5.3:1 on orange) | ink |
| `--chart-series-2` | `--highlight` | `--highlight` |

**Where orange goes** (Eyad, 2026-12-13, after the first draft: "use the orange inside the interface, on the home and elsewhere"):
- **The plan card:** the page's one solid orange surface (ADR-092's FeatureCard), with ink text. On the Studio home it sits beside the turquoise chart, so the page shows both brand colours with one job each.
- **A chart's second series:** the line on the same scale, its tooltip key and its legend. First use: new workspaces beside sign-ups on the Back Office overview.
- **The one figure a page sets apart:** a `highlight` tone for `StatCard` and `TypeTile`, with an orange tint tile and corner shape. On the Studio home it is "Live agents".
- **"New" moments:** the round plus on "New agent" is solid orange. The button inside a form stays turquoise.
- **A share of a whole:** `ProgressRow` with `status={false}`, such as workspaces per plan in the Back Office. A quota (`status` on) stays turquoise, then amber and red, so orange never sits beside a status it could be confused with.
- **A workspace's own tile** (`Monogram`, square): the workspace switcher in the column and the agency's workspace list. A person's round avatar stays neutral.
- **The brand mark**, and the public site's highlights, which already use it.

**Where orange never goes:**
- a button (filled or outlined), a link, a focus ring, the current row, or a selection: turquoise keeps all of these;
- a status (error, warning, success): orange must never read as "something is wrong", so a chart's error series stays red;
- text on a page, except as `--highlight-text`, which passes 4.5:1. The raw orange is 3.7:1 on white.

**Contrast:** five new pairs are added to `tools/contrast.ts` (ink on orange, `--highlight-text` on the surface, on the canvas and on its tint, and the chart line at 3:1). `pnpm ui:contrast` passes all 86 pairs.

## Consequences

- Every screenshot baseline changes slightly (the greys), and the Studio home's plan card turns orange.
- The Back Office sign-ups chart gains a second line (new workspaces) and a legend. `LineChart` takes `secondName` and `ChartDay.second`, and `chartGeometry` takes a shared `scale`.
- A new use of orange outside these places needs this ADR amended.
