# ADR-129: Web chat with no allowed sites refuses other sites

**Status:** proposed (security audit 2026-12-19, F-08)

## Context
ADR-114 §7 and `originAllowed` (`packages/channels/src/web-chat.ts`) say an empty "allowed websites" list allows **any** origin. Every new web chat therefore starts open. Any website can embed a customer's widget and spend that workspace's replies (model cost and plan quota). Nothing tells the owner this is happening. This is a fail-open default.

PR sec-f08 adds a warning on the Deploy page and in the Channels field help. That doesn't close the hole.

## Options
1. **Keep fail-open, warn only** (done in sec-f08). No break, but the risk stays for anyone who ignores the warning.
2. **Fail closed for new channels.** A web chat created from now on starts with the workspace's own site, taken from the agent's knowledge URL when known, or else refuses sessions until a site is listed. Existing channels with an empty list keep working, with the warning. Our own surfaces are always allowed: the hosted chat page (`/chat/v1/<id>/page`, same origin as the api) and the Studio preview (sandboxed frame, origin `null`, only with a short-lived preview token).
3. **Fail closed for all channels at a set date.** Like 2, plus a notice and a date, after which empty lists refuse everywhere.

## Recommendation
Option 2 now, then option 3 after checking which live channels still have an empty list. Engosoft's sites must be listed first, or their widgets stop.

## Consequences
- `originAllowed` gets a per-channel flag (`originsRequired`) instead of a global rule. A migration sets it to true for new rows only.
- The hosted page and the Studio preview need explicit allowances, with tests.
- The Studio's Channels form must not save an empty list on a channel that requires one.
- Owner decision needed: options 2 and 3, and the date.
