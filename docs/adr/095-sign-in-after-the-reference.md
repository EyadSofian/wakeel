# ADR-095: Sign-in and sign-up after the 2026-12-13 reference

**Status:** accepted (Eyad, 2026-12-13: "Approve ADR-095").
**Owner input:** Eyad did not like the ADR-094 design. He sent a reference: a clean form on the page, and a large brand-colour panel with a headline, a real product screenshot with a floating card on it, and a strip of customer logos. He also asked for it to be smoother and more animated, and for a live password-strength meter.
**Supersedes:** ADR-094 §"Layout" (the form card) and §"Brand panel content" (the agent scene and the steps strip).
**Keeps:** ADR-094 §"The way in" (providers from the API first, then email) and its token removals; ADR-066's behaviour; ADR-078 §9.

## Decision

### Form side

- The form sits on the page itself (`--bg-surface`), in one column (`--size-auth-form`, 400 px). There is no card.
- Social buttons come first, one per provider the API returns (production: Google only, shown full width). Several providers would sit side by side.
- Then "or with email" and the email form. It exists because better-auth has email and password enabled and password accounts exist.
- **Fields** answer focus with the halo (`--shadow-halo`) growing in over `--duration-base`.
- **Buttons** press (`wk-press`, `--press-scale`).

### Brand panel

- **Surface:** solid turquoise, rounded, the same in both themes.
- **Text:** a headline and one line.
  - Sign-in: "Agents that work the way your team does."
  - Sign-up: "From your website to a working agent."
- **The Studio as it looks once you are in:** a dashboard card from the workspace home, built from the same tokens. It holds the week's stats (messages, live agents, errors), the chart, and two agents.
- **One floating card over it:**
  - sign-in: a live reply;
  - sign-up: "Reading your website", with a pages-read counter and a progress bar.
- **"Connects with":** WhatsApp, Chatwoot, Salla, Zid, Odoo and HubSpot. These are the integrations the public site names, written as text, never as copied trademarks.
- **Data:** the panel uses the review workspace's sample data and makes no claim about the visitor. It is `aria-hidden`, because the page says everything it shows in words.

### Motion

All of it uses tokens, and reduced motion turns it off (everything rests in place, with the counter at its end):
- the dashboard card, its stats, its agents, the floating card and the strip float in one after another (`wk-show-in`: `--motion-rise-card` over `--motion-drawer`, staggered by `--motion-stagger-step`);
- the floating card then bobs on `--float-loop`;
- the counter climbs once over `--auth-count`;
- moving between sign-in and sign-up plays the panel in again (it is keyed by the screen).

### Password meter

- **Bands:** Too short, Weak, Fair, Good and Strong. The bar fills in quarters and moves from `--error` to `--meter-warning`, `--accent` and `--success`, animating its width and colour.
- **Weak** is also any common password (a short built-in list) or a pattern: a repeated character, a run, a keyboard row or a repeated chunk.
- **Never a gate, never sent:** it is advisory and client-side only, and the form still validates only the server's rule (8 to 128 characters).
- **Semantics:** the meter is `role="meter"` with the band as its value text, because a native `meter` cannot animate.

## Consequences

- **What production shows:** production offers Google only, so on the live site sign-in and sign-up show Continue with Google first. The email fields (and on sign-up the meter) are still there below "or with email", because email sign-in is enabled on the API.
- **Removed:** `AuthScene` and its CSS and strings, `--auth-scene-loop` and the steps strip.
- **Changed:** every auth baseline.
- **The way back** ("Back to sign in", on Take a demo and Forgot password) sits just above the heading, not in the top bar (Eyad, 2026-12-13). The top bar keeps only the brand, the language and the theme, so it never wraps on a phone.
