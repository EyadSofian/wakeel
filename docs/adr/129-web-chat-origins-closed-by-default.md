# ADR-129: Web chat with no allowed sites refuses other sites

**Status:** accepted (Eyad, 2026-12-21: "وافقت على ADR-129، نفّذ"). Security audit 2026-12-19, F-08.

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

## As built (2026-12-21)

The recommendation was option 2 now and option 3 later, once we knew which live channels still had an empty list. That check came first: on 2026-12-21 production had **no inbox channels at all**, so no web chat had an empty list to break. The two steps therefore collapse into one, closed by default for every channel. That makes the per-channel `originsRequired` flag and its migration unnecessary.

- `originAllowed` (`packages/channels/src/web-chat.ts`): only an exact match on the channel's list. An empty or missing list allows no website.
- The channels service refuses a website that isn't on the list with `web_chat_origin_not_allowed` (403), which names the fix. It sends no CORS headers for it.
- **The chat's own page** (`/chat/v1/<id>/page`) keeps working: the browser marks its calls `sec-fetch-site: same-origin`, and a page's script can't set that header.
- **The Studio preview** makes no session calls (preview mode), so nothing changes there.
- An empty list can still be saved. It means "closed", and that is safe. The Deploy page warns "No website can open this chat yet", with a link to Channels. The Channels field help says the same.
- This supersedes the "empty allows any" line of ADR-114 §7.

