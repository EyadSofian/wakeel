# p23-1 site redesign: plan sheet, models included, scroll motion

Owner feedback, 2026-12-12: the landing page and the pricing split felt weak, the copy needed work,
and the motion was there but too faint. Same day: customers never bring model API keys; they pick a
model and Wakeelk runs it on its own provider accounts.

Screenshots: `p23-1-site-redesign/` (before, English and Arabic at 1440, English at 390, the
matrix, and frames of the price turn). The marketing site is light only, so there is no dark set.

## First pass (the site on `main`)

| Check | Result | Evidence |
|---|---|---|
| A visitor sees every plan without interacting | fail | the book opened on a cover with three prices; each plan sat behind "Turn the page", seven pages in all (`before-pricing-1440.png`) |
| Comparison table is readable | fail | the home page's `.mk-compare` grid leaked into the table: the header row sat at the left and the rows were pushed into a narrow right column |
| Enterprise is visible next to the plans | fail | it was page 6 of the book, after the add-ons |
| Copy matches the model decision | fail | 15+ places said "your own model keys" or "your provider bills you", including the FAQ, the plan features and the OpenAI and Anthropic pages |
| Copy matches today's Studio | fail | the home tour and the Studio page described "nodes and cards on one canvas", which Studio v2 removed |
| Enterprise positioning | fail | Starter was "for a developer or a small business" |
| Footer lists | fail | every footer column showed bullet points |
| Scroll motion | fail | sections below the fold appeared with no entrance at all |

## After

| Check | Result | Evidence |
|---|---|---|
| Every plan visible at once | pass | Starter, Business and Agency side by side on one sheet at 1440, stacked at 390; the Playwright test asserts all three prices without a click |
| Columns line up | pass | the columns share rows through subgrid; the test checks that all three buttons have the same top |
| The book's spirit is kept | pass | joined pages with shared rules, the last page dark, and the figures turn about their top edge one plan after another on the billing switch (`price-turn-frames.png`: Starter has turned while Agency is still showing the old price) |
| Annual label does not reflow | pass | shortened to "$2,280 a year, you save $120." so it stays on one line at 1440 and the buttons do not move |
| Enterprise | pass | a solid turquoise strip under the sheet with four points and a dark "Contact sales" button |
| Comparison matrix | pass | renamed `.mk-matrix`; grouped rows (monthly allowances, build and run, teams and quality, agencies); sticky plan header with each monthly price; Agency column tinted (`matrix-en-1440.png`) |
| Model decision | pass | `byok` claim replaced by `managed-models` in the registry and `docs/marketing/feature-claims.md`; the Playwright test asserts "Your own model keys" appears nowhere on pricing |
| Studio copy | pass | home tour, Studio page and claim now describe describing an agent, specialists and tools as a graph |
| Arabic | pass | فصحى throughout; the sheet reads right to left with Starter on the right (test asserts it); numbers keep `dir="ltr"` |
| Phone | pass | 390 px: plans stack, Enterprise and the promises stack, no horizontal overflow (test asserts it) |
| Scroll reveal | pass | blocks below the fold rise 28 px and fade in, siblings 70 ms apart; nothing on screen at load is hidden; `prefers-reduced-motion` skips it; 18 blocks hidden-then-revealed on the home page, no console errors on any of the 88 pages |
| Tokens only | pass | every duration, spring and distance is in `src/motion.ts` (`reveal`, `priceTurn`, `sheetIn`); colours and spacing come from tokens |
| No glass, blur, gradient, glow or grid | pass | every surface is solid: white sheet, `--neutral-950` Agency page, `--accent` Enterprise strip |

## Not done here

- The Platform section pages (Autonomous node, tables, traces, evaluations) still describe the
  canvas-era product in detail, and `/product/canvas.jpg` is an old Studio screenshot. Rewriting them
  needs new product shots from Studio v2; listed as a follow-up in the PR.
- `managed-models` is marked Preview. The site must not go live with it until the platform-managed
  models work ships, or the pricing page promises something the Studio does not do yet.
