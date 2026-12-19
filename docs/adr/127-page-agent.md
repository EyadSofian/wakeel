# ADR-127: A page agent with a face that works the Studio for the signed-in member

**Status:** proposed
**Date:** 2026-12-19
**Builds on:** ADR-079 (Studio v2 and the Architect), ADR-102 (bundle budget and `@wakeel/web`), ADR-025 (emulator traffic), ADR-085 (plans and metering), ADR-076 (public site on the Studio's domain), ADR-114 and ADR-123 (web chat), ADR-120 and ADR-121 (connector write claims), ADR-126 (integrations hub, in progress)
**Changes:** adds a route catalogue to `packages/contracts`, a page-agent turn route to the api, a lazy Studio module, and one dependency (`visi-react`). It does not change any existing contract, table or token.

## Context

On 2026-12-19 Eyad sent a video about [visi](https://github.com/joshkim456/visi) ("A face for your agent"), a React component that draws an agent's face with feelings, gestures and gaze. He asked for a character that lives on Wakeelk's own site and in the Studio. It moves around the page, shows feelings, plays and talks with the person, and does real work by calling Wakeelk's own API. His examples were "check the database", "check the knowledge base", "build this feature", "connect me to Stripe" and "connect me to Odoo". It should do the work and report back. He also wants it for marketing.

Three facts shape the answer.

1. **The Studio already has everything the character would do, behind its own routes.** Agents, knowledge bases and test search, the Architect (`POST …/bots/:botId/agent/architect`), connections and integrations each have a route that checks the member's permission (`requireMember(…, "bot.read")` and so on), runs inside `withWorkspace`, and takes the CSRF header on mutations (`@wakeel/web/api`). The character needs no new power. It needs to drive what the member could already click.
2. **The routes have no machine-readable catalogue.** Each Fastify handler parses its own zod schema inline (`apps/api/src/routes/*.ts`). The OpenAPI files in `docs/04-contracts/` cover the Bridge, tables, plans and integrations only, not the Studio routes. "Generate tools from the routes" therefore needs a catalogue first.
3. **The public site and the Studio share one domain (ADR-076), but not one audience.** A visitor to `wakeelk.org` is usually anonymous, so the character there has no member to act as.

### visi, checked on the installed package

Checked on `visi-react@0.2.0` from the npm tarball, not from memory.

- **Licence:** MIT, © 2026 joshkim456. No runtime dependencies; React 18 or 19 as a peer. No install scripts.
- **What it does:** raw WebGL on one `<canvas>` (no three.js). It exports `Visi`, `useVisi`, `createVisi`, `expressTool`, and the name lists. The store has `feel(name | point, { hold, over, settleMotion })`, `idle/listen/think/speak/work()`, `accent(kind)`, `character({ figure | head, body })`, `load(preset)` and `subscribe`. Props are `visi`, `target` (a ref or `{ x, y }`), `framing` (`bust` or `face`), `still`, `className`, `style` and `label`.
- **Code review:** the 55 files in `dist/` contain no `fetch`, `XMLHttpRequest`, `WebSocket`, `eval`, `new Function`, dynamic `import()` or storage access.
- **Size:** 231 KB of unminified JavaScript, 69 KB gzip before minification. Expect 35–45 KB gzip once Vite minifies it, to be measured by `pnpm bundle:budget` in the spike.
- **Accessibility:** the canvas has a `label` prop, defaulting to "A figure with two glowing eyes". With `prefers-reduced-motion: reduce` the component renders still frames itself (`useSyncExternalStore` on the media query), and `still` forces the same.
- **Risk:** one maintainer, four versions, the first published on 2026-12-11. It is eight days old and has a single owner.

## Decision

### 1. Where it runs

| Surface | Who | What the character can do |
|---|---|---|
| **Studio** (`/w/:ws/…`) | the signed-in member | everything in §2, as that member |
| **Public site** (`wakeelk.org`) | an anonymous visitor | talk, using Wakeelk's own public web-chat agent (ADR-114/123) as its brain; show feelings; move around; point at sections and buttons on the page. No member tools. "Connect me to Stripe" there answers with what the integration does and a "Start free" link. |

The Studio comes first. The public site follows once the Studio version is accepted. On the site, the character is a face on the web chat that already exists: its conversations are live traffic of Wakeelk's own workspace, counted like any other web chat. A signed-in member who opens the public site gets an "Open in Studio" link, not member tools. The public site has no CSRF token, and keeping both surfaces on one code path for member actions is simpler and safer.

### 2. How it acts: tools generated from a route catalogue, run in the browser as the member

**The catalogue.** `packages/contracts/src/route-catalogue.ts` declares each route the character may use, once:

```ts
defineRoute({
  id: "agents.list",
  method: "GET",
  path: "/v1/workspaces/:workspaceId/agents",
  params: z.object({ workspaceId: WorkspaceId }),
  query: z.object({}).optional(),
  body: undefined,
  response: z.object({ data: z.array(AgentListItem) }),
  permission: "bot.read",
  effect: "read",            // read | write | destructive
  summary: "List the agents in this workspace",
  agentTool: true,
})
```

- `effect` is declared, not inferred from the method. Knowledge test search is a `POST` that changes nothing, so it is `read`. Publishing an agent is `write`. Deleting or disconnecting something is `destructive`.
- The api's handler for the route parses with the same schemas, so the catalogue cannot drift. A contract test asks Fastify (`app.hasRoute`) whether every catalogue entry is registered, and fails otherwise.
- Only entries with `agentTool: true` become tools. These are never tools: sign-in, session and auth routes; API keys and signing secrets; billing and checkout; member and role changes; the admin and Back Office routes; anything whose response carries a secret.

**Tool generation.** `packages/web/src/page-agent/tools.ts` turns each catalogue entry into a tool: a name (`agents_list`), the summary as the description, and an input JSON Schema made from the zod `params`, `query` and `body` with `z.toJSONSchema`. The current workspace and bot ids come from the page, never from the model, so they are not in the input. The input is parsed with the same zod schema before any call, and the response is parsed with `response` before the model sees it.

**Where tools run: in the browser.** The model's turn runs on the server (§3) and returns tool calls. The browser runs each call through `api()` from `@wakeel/web/api`. That means the member's session cookie, their CSRF token, their permissions, `withWorkspace`, the audit log and the plan checks, exactly as if they had clicked. The server never holds a service key or a second credential for the character. A refusal (403, 409, a plan limit) comes back as a problem document, the character shows it with its title and fix, and the model gets the code.

**Writes need a click.** A `write` or `destructive` tool call never runs straight away. The chat shows a confirm card: what will happen in one sentence, the target by name, and "Run" and "Cancel". Destructive cards use the danger button and name what cannot be undone. Nothing runs until the member clicks Run, and the card shows what ran and its result afterwards. A tool call proposed after the agent has read knowledge or tool output (which may carry injected text) is marked "suggested after reading <source>", so the member knows why it is being asked.

**What the examples mean:**

| Eyad's words | What the character does |
|---|---|
| "check the database" | read tools over the member's tables and rows (`tables.list`, `table-rows.search`), and agent runs (`agents.runs`) when they ask about errors |
| "check the knowledge base" | `knowledge.list` for the open agent, then `knowledge.test-search` with the member's question; reports the passages and their files |
| "build this feature" | drives the existing Architect: `agents.architect` with `mode: "change"` and the member's description, then shows the Architect's proposal in the Build screen for the member to accept as they do today. It writes no code and touches no repository. |
| "connect me to Stripe / Odoo" | opens the integrations hub (ADR-126) on the right card and fills what it can; saving credentials or starting OAuth is a confirm card, and the member types any secret into the hub's own field, never into the chat |

### 3. The model and the prompt

- **Route:** `POST /v1/workspaces/:workspaceId/page-agent/turns`, streamed as SSE like the test chat. It takes the conversation so far, the tool list the browser generated from the catalogue (checked by the server against the catalogue, by name), and the results of the browser's tool calls. It returns text deltas, tool calls and feelings.
- **Model:** a platform-managed model (2026-12-12 decision: no customer keys), chosen in platform settings, with the workspace's model tier respected.
- **Prompt rules (CLAUDE.md §9):** the system prompt is fixed text in the repository: who the character is, the effect rules, and that it never asks for a secret in chat. The member's messages, page text, knowledge passages and tool results are user or tool messages, never part of the system prompt. Secrets, keys, session and CSRF tokens never reach the model, a trace or a log. Catalogue responses that could carry one are excluded from the catalogue (§2).
- **Feelings come from the model, through visi's `expressTool`.** Its schema is sent as one more tool, `express`, which is handled in the browser and never calls the api. Activities come from the chat's own events: `listen()` while the member types, `think()` when the turn is sent, `work()` while a tool runs, `speak()` while text streams, `idle()` at the end.
- **Metering:** a page-agent turn is emulator traffic (ADR-025): `mode = emulator`. It is never billed, counted or rate-limited as a live conversation. Its model tokens are recorded against the workspace as platform cost, as test-chat tokens are, so the Back Office sees the spend. A per-member rate limit protects the platform key (proposed: 30 turns per 10 minutes).
- **Failures** have a code, a title and a fix, and appear in the chat and in the member's trace: `page_agent_tool_refused`, `page_agent_model_unavailable` and `page_agent_tool_unknown` join `errors.ts`.

### 4. visi in the Studio

- **Dependency:** `visi-react@0.2.0`, pinned exactly, added to `THIRD_PARTY_NOTICES.md` and checked by `pnpm licences`. Because the package is new and has one owner, we review the diff of every upgrade (it is 55 small files), and we keep the option of vendoring the MIT source under `packages/ui/vendor/visi` with the notice if the package is abandoned.
- **Bundle:** the character is a lazy chunk (`React.lazy` + dynamic import), fetched in idle time after the shell, and only when the member has the character on. It adds nothing to ADR-102's first-load budget (197 KB). It must fit the 80 KB largest-lazy-chunk budget. If visi and the chat together come close to 80 KB, the chat ships in its own chunk.
- **Look:** a figure tinted with the brand turquoise (`colours.tint`) so it adds no second accent colour. The figure's eyes glow and its body is shaded. Design system §1 bans glow and gradients on interface surfaces. We read the character as an illustration, like the agent art on the home screen, not as interface chrome. **This is Eyad's call** (question 3).
- **Accessibility:** the canvas has a translated `label` ("Wakeelk's assistant, listening", updated with the activity). The chat is a normal `role="log"` region with `aria-live="polite"`, reachable by keyboard. The character can be closed (Escape or the close button), and turned off in the member's preferences. `prefers-reduced-motion` renders still frames (visi does this itself) and turns off all movement around the page (§5). Feelings still change, as a still frame.
- **Text:** everything the member, the model or a tool wrote renders with `dir="auto"`, never through `dangerouslySetInnerHTML`. Arabic and mixed-direction fixtures from `packages/testing/fixtures/rtl.ts` are part of the tests.

### 5. Movement without covering content

- **Home position:** the bottom corner on the end side (bottom-right in LTR, bottom-left in RTL), 96 × 96, inside the page gutter, above page content and below dialogs, sheets and toasts (`z-index` token for floating surfaces).
- **Roaming:** only along a lane at the bottom edge of the main area, never over the sidebar or the top bar. Before each move the character samples the target spot with `document.elementsFromPoint`. It stops if the spot holds an interactive element (button, link, input, a row the member can click) or text the member is reading.
- **Rules:** it never moves while the member types, scrolls or drags. It moves at most once every 20 seconds while idle, and it parks in its corner when the chat is open, when a dialog or sheet is open, or when the window is narrower than the tablet breakpoint.
- **Playing:** it looks at the pointer (visi's `followPointer`), and at the button it just suggested (`target` ref), with a `glance` or `soft-nod` when the member clicks it. It does not chase the pointer across the page.
- **Member control:** it can be dragged to any corner; the corner is remembered per member in local storage as a convenience. A "Hide the assistant" item in the person menu turns it off.
- **Reduced motion:** no roaming, no travel animation, a still frame. Opening and closing the chat uses the 80 ms opacity change of design system §2.6.
- **Motion values** come only from `packages/ui/src/motion.ts`. A new `pageAgent` entry is added there: walk speed and the park transition.

## Options

### Where tools run

| Option | For | Against |
|---|---|---|
| **A. Browser runs the tools with `api()`** (recommended) | The member's own cookie, CSRF, permissions and audit; no new credential; the confirm card is native UI; nothing on the server can act beyond what the member could click | One extra round trip per tool call; the tool loop spans the browser and the server |
| B. Server runs the tools in-process (`app.inject` with the member's cookie) | One loop on the server; fewer round trips | The server forwards a session cookie to itself; CSRF has to be faked or skipped; a confirm step needs a pause-and-resume protocol like test-chat approvals |
| C. A service key with broad scope | Simplest code | Breaks the member's permission model; a prompt injection could do anything the key can; ruled out |

### Where the tool list comes from

| Option | For | Against |
|---|---|---|
| **A. A route catalogue in contracts, used by the handlers** (recommended) | One source; zod gives JSON Schema; the agreement test catches drift; it also grows into an OpenAPI file for the Studio API later | Routes move to the catalogue one at a time |
| B. Hand-written tools in the Studio | Fast for five tools | Drifts from the api; repeats every schema; fails the DRY gate |
| C. Generate from `docs/04-contracts/*.openapi.yaml` | Already exists for some APIs | Does not cover the Studio routes |

### Where it lives

| Option | For | Against |
|---|---|---|
| **A. Studio first, then the public site as a face on Wakeelk's own web chat** (recommended) | Real work needs a member; marketing reuses the web chat agent and its metering | Marketing waits for the Studio version |
| B. Both at once | One launch | The site has no member, so its "real work" would be fake or would need anonymous write access |
| C. A demo workspace for anonymous visitors on the site | Visitors see real tool calls | A public, shared workspace that strangers write to needs abuse controls, cleanup and its own plan; not worth it before the Studio version proves itself |

### The face

| Option | For | Against |
|---|---|---|
| **A. visi-react, pinned and reviewed** (recommended) | MIT, no dependencies, small, already does feelings, gaze, gestures, reduced motion and an agent tool | Eight days old, one maintainer |
| B. Our own SVG face with `motion` | Fully ours; no glow | Weeks of character animation to reach what visi does |
| C. A Lottie or Rive character | Designers can animate it | New runtime (Rive's is about 150 KB); still needs feelings wiring |

## Recommendation

A for each: Studio first, tools from a contracts route catalogue run in the browser as the member, writes behind a confirm card, the model on a server turn route metered as emulator traffic, visi pinned and lazy, and roaming only along the bottom lane with reduced motion turning it off.

Build order after approval:
1. the catalogue with the agreement test, starting with the read routes;
2. the turn route, the model and the errors;
3. the Studio module (character, chat, confirm cards, movement);
4. write tools: the Architect, then integrations once ADR-126 lands;
5. the public site's face on the web chat.

## Questions for Eyad

1. **Surfaces.** Studio first, with the public site later as a face on Wakeelk's own web chat and no member tools? (Recommended: yes.)
2. **Writes.** Every write or destructive action shows a confirm card and runs only after a click, with no "always allow". (Recommended: yes, for now.)
3. **The look.** visi's figure has glowing eyes and shading. Do you accept it as an illustration that the no-glow rule does not cover, tinted turquoise? Or should we turn the glow down through visi's colours, or draw our own figure? (Recommended: accept, tinted.)
4. **Which figure.** visi has seven figures (`keeper`, `visitor`, `sprout`, `sentinel`, `lantern`, `flame`, `warden`). The spike uses `visitor`. Pick one, or ask for a few to compare.
5. **Model and cost.** The page agent uses a platform model, metered as platform cost, never as a live conversation, with 30 turns per 10 minutes per member. (Recommended: yes.)

## Consequences

- The Studio gains an assistant that can only do what the member can do, with the same audit trail.
- The route catalogue becomes the start of a Studio OpenAPI file. Handlers move into it one route at a time.
- One new browser dependency with a small, reviewed surface. The first screen does not grow.
- Prompt injection from knowledge or tool output cannot cause a write without the member's click.
- Not in scope: voice (visi's `voice()` stays unused until a voice ADR); the character on customers' own sites (it could become a web chat option later, by its own ADR); code generation of any kind.
