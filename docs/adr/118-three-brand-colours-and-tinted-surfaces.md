# ADR-118: Three brand colours with fixed jobs, and tinted surfaces

**Status:** accepted (Eyad, 2026-12-17: "موافق على الاتنين"). The questions at the end were not answered separately, so the recommended defaults apply.

**Owner input:** Eyad, 2026-12-17:
- "I'm not using my design system, the cards, the animation or my colours."
- "The boxes are always white on black."
- Asked to choose between more orange, more light blue and blue, or all three, he chose "all three together".

**Changes:**
- Design system §1 principle 1 ("quiet chrome, coloured nodes") and §2.1 "category colours appear nowhere else".
- ADR-096's "where orange goes" list.

**Keeps:**
- Turquoise as the only colour for "act here": buttons, links, focus and selection.
- ADR-104: no resting glow, and one icon set.
- ADR-092: one dashboard system.

## Context

- Turquoise (#2bcfce) is the only accent. Orange (#ec4d25) is allowed in seven named places (ADR-096). Every other surface is neutral.
- On the Inbox, Deals, Channels, Contacts and Tasks screens, that leaves white cards on a grey page (dark: black on black).
- The only colours left are on the primary button and the channel logos.
- The stages of a pipeline, the state of a conversation and the kind of a record all look the same. The user reads labels where colour could have told them at a glance.
- The node category colours (ADR-017) already include a blue, `--cat-logic` (oklch hue 250). Outside the canvas we do not use them.

## Options

1. **Keep ADR-096.** Rejected by the owner.
2. **Make orange the accent.** Orange sits 8° from error red (ADR-096). It would make every primary button look like a warning.
3. **Three colours, each with one job, plus tinted surfaces.** *(Recommended, and the owner's choice.)*

## Decision

### 1. Jobs

| Colour | Token family | Job | Never |
|---|---|---|---|
| Turquoise `--brand-turquoise` | `--accent*` (unchanged) | Act here: the primary button, links, focus, the current row and selection. Also agents and AI: the AI handler badge and AI drafts. | Status |
| Orange `--brand-orange` | `--highlight*` (ADR-096) | "New and yours": the New button's plus, the unread and unreplied counts on views, the one figure a page sets apart, the plan card, and a workspace's tile. | Buttons, links, status, selection |
| Blue `--brand-blue` (new, oklch 0.56 0.15 250, the same hue as `--cat-logic`) | `--info*` (new) | People and records: human handlers, contacts, companies, deals in progress, and information banners. | Buttons, selection |

Status keeps its own colours (success, warning, danger). No brand colour stands in for a status.

### 2. Tinted surfaces

There is one new token per brand colour:
- `--<c>-surface`: 6% light / 10% dark mixed into `--bg-surface`;
- `--<c>-surface-border`: 18% light / 28% dark.

They go on:
- **Stat cards.** The four cards on a page rotate in a fixed order: neutral (ink), blue, orange, turquoise. The icon tile is solid and the card body is tinted. This replaces "every card white".
- **Pipeline stages.** Each stage gets a hue from a fixed, ordered 6-step ramp: blue, turquoise, the trigger teal, amber, orange, neutral. Won stays success green and lost stays neutral. The column header strip and the card's start edge (2 px, logical `border-inline-start`) carry it. The admin can pick a stage's hue from the ramp.
- **Lifecycle stages and labels.** They use the same ramp, as a pill with a tinted fill and ramp-coloured text that passes 4.5:1.
- **Inbox views.** The view's count pill is orange when something is unreplied and neutral otherwise.
- **Channel marks.** They keep the provider's own logo colour (already the case).

### 3. Contrast and dark mode

- Every new pair goes in `tools/contrast.ts`:
  - ramp text on its tint ≥ 4.5:1;
  - the tile icon on the solid tile ≥ 3:1;
  - the stage strip against the surface ≥ 3:1.
- `pnpm ui:contrast` must pass in light and dark.

### 4. Motion

The new screens use the existing tokens in `packages/ui/src/motion.ts`:
- list enter;
- the card lift that runs while a card is dragged;
- the sheet slide;
- the count tick.

No new motion values without amending the motion tables.

## Consequences

- Design system §1 and §2.1 are rewritten in the same PR as the tokens, with a line under "Doc corrections".
- Every Studio and Back Office baseline that shows a stat card changes. They are re-shot in light, dark and RTL, and the review records it.
- Category colours stop being "canvas only". The rule becomes: a colour is used only in the job this table gives it.
- Risk: too much colour. Mitigation: one tinted family per card, and no tinted text on a tinted page section. Checklist question 4 ("is colour doing a job?") is asked of every shot.

## Questions for Eyad

1. Accept the three jobs as written, with blue for people and records and turquoise for action and AI?
2. May the stage colour ramp be chosen per stage by the admin, or stay fixed by position?
