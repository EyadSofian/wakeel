# ADR-110: Agents behind chatwoot-actions — a router pair, an inactivity note, channel-bound tool fields and a small-talk model

**Status:** accepted (Eyad, 2026-12-15). Proposed the same day.
**Owner input:** Eyad, 2026-12-15: move Fahd (Engosoft's Botpress triage bot) onto a Wakeelk v2 agent; reuse every existing token, webhook and service (Chatwoot at chat.engosoft.com, the `chatwoot-actions` service, n8n); rotate nothing; faster, fewer tokens, no wrong replies; replies on `gpt-6.1-terra`, greetings on `gpt-6-luna`, never Sol.
**Changes:** `apps/adapter-chatwoot` gains a second pair kind, `router`, with an inactivity note. `HttpToolSpec` gains `bind`. `ModelSpec` gains `fast`. No migration.
**Builds on:** ADR-079 (agents on LangGraph), ADR-107 (end-user context), ADR-073 (fast model for small talk only), ADR-020 (egress), Phase 14 (Chatwoot adapter).

## Context

Fahd answers Engosoft customers who write again after their Chatwoot conversation was resolved. It sorts them into sales, operations or complaints, asks for what is missing and hands the conversation to people. Three pieces make that work today, and only one of them is Botpress:

1. **`chatwoot-actions`** (Engosoft's own service on Railway) receives Chatwoot's account webhook and decides whether the bot may answer at all. It forwards a customer message only when the conversation carries the `needs-bot` label and has no active human, or when it is a fresh re-entry after a resolve. It skips broadcasts and campaign replies, and it transcribes voice notes. It then POSTs a Botpress-webhook body to `BOTPRESS_WEBHOOK_URL`: `conversationId: "chatwoot-conv-<id>"`, the text, and a context object with the sender's name and phone. Bot replies come back to its `POST /botpress/response`, authenticated by the shared secret `x-botpress-secret`. Before posting a reply to Chatwoot it checks again that the conversation was not resolved meanwhile.
2. **Botpress Fahd** triages. When done, it POSTs `/botpress-cloud` on chatwoot-actions with `{conversationId, department, summary, fullName, phone, course, complaintSummary, resolvedReentry: true}`. chatwoot-actions posts the summary as a private note, opens the conversation, routes it by department, staff online status and business hours, sends the queue or after-hours message, and removes `needs-bot`. After 4 minutes without a customer reply, Botpress's Timeout flow posts the private note "⏱️ تنبيه: انتهت مدة انتظار رد العميل. تم فتح المحادثة للمتابعة." and opens the conversation. It does this with a Chatwoot token hard-coded in the flow, and it does it even after a hand-over.
3. **Chatwoot** is the inbox. Wakeelk never becomes one (thesis §5).

What Wakeelk has today does not fit:

- **`apps/adapter-chatwoot`** is an *agent bot* adapter. Pointed at the inbox, it would receive every message, bypassing every gate in chatwoot-actions. Its hand-over posts a note, opens the conversation and assigns one fixed team. It has no department routing, business hours, queue messages or label removal. Re-implementing chatwoot-actions' routing in Wakeelk would copy Engosoft-specific logic into the platform and change behaviour.
- **ADR-107** gives the agent the end user's name, phone and attributes as a `<user_context>` block, and the model "fills tool inputs" from it. For the hand-over that is not good enough. The model would copy the Chatwoot conversation id by hand, and one wrong digit routes **another customer's** conversation, with Fahd's summary posted into it.
- **No inactivity action exists for v2 agents**, and the v1 one fires every 30 s (PR #139, open).
- **v2 has no fast model.** Every greeting is a terra call. ADR-073's small-talk rule lives in `packages/autonomy`, which ADR-079 retires.

## Options

**How the agent reaches Chatwoot**

- **A. Agent bot on the inbox through `adapter-chatwoot`, with chatwoot-actions' routing re-built in Wakeelk.** About 1,000 lines of one customer's routing, working hours and campaign rules would move into the platform. Behaviour drifts, and both services would act on the same webhooks. Rejected.
- **B. Change chatwoot-actions to call the Bridge API.** This is a code change and a redeploy of Engosoft's service. Rollback is another redeploy, and Wakeelk still lacks the inactivity note and safe ids.
- **C. A `router` pair in `adapter-chatwoot` that speaks the protocol chatwoot-actions already speaks to Botpress (recommended).** chatwoot-actions changes **one environment variable**, `BOTPRESS_WEBHOOK_URL`. Its gates, voice transcription, reply checks and routing run unchanged. Rollback is setting the variable back: the Botpress bot keeps working until it is switched off.

**How the hand-over gets the conversation id**

- **M. The model copies it from `<user_context>`.** It is wrong some of the time, and the cost of wrong is high. Rejected.
- **N. Route the hand-over through the adapter (the `handoff` tool), which knows the id.** The `handoff` tool's input is fixed (reason and summary), and Fahd needs department, name, course and complaint. Widening it would make a generic tool Engosoft-shaped.
- **O. Bound fields on the HTTP tool (recommended).** The builder declares that a body field comes from the conversation, never from the model. The runtime fills it from the same end-user record ADR-107 reads. This is general: any tool that must act on "this conversation" or "this user" needs it, including Majed's lead lookup by phone.

## Decision (C + O, plus the inactivity note and the small-talk model)

### 1. Router pairs in `adapter-chatwoot`

A pair gets `kind: "agent_bot"` (today's behaviour, the default) or `kind: "router"`:

```json
{
  "kind": "router",
  "id": "16-64 random URL-safe characters",
  "routerBaseUrl": "https://chatwoot-actions-production-….up.railway.app",
  "routerSecret": "the existing WEBHOOK_SECRET",
  "bridgeBaseUrl": "https://<platform>",
  "bridgeKey": "wk_bridge_…",
  "bridgeSigningSecrets": ["whsec_…"],
  "chatwootBaseUrl": "https://chat.engosoft.com",
  "chatwootAccountId": 2,
  "chatwootToken": "the existing CHATWOOT_API_TOKEN (only for the inactivity note)",
  "inactivity": { "minutes": 4, "note": "⏱️ **تنبيه:** انتهت مدة انتظار رد العميل. تم فتح المحادثة للمتابعة.", "label": "needs-bot" }
}
```

**Inbound: `POST /router/<pair id>/messages`.** This is the address chatwoot-actions gets as `BOTPRESS_WEBHOOK_URL`.

- The pair id in the path authenticates the call, as it already does for agent-bot pairs. chatwoot-actions also sends `Authorization: Bearer <BOTPRESS_PAT>`; the adapter ignores it. That PAT is a Botpress account credential, and the adapter never holds it.
- The body is the Botpress-webhook shape chatwoot-actions sends today. It is parsed loosely, like the agent-bot webhook: only the fields used are read.
- The adapter answers `202` at once, then calls the Bridge. chatwoot-actions awaits this request, and Chatwoot's webhook must not wait on a model.
- Mapping:
  - External conversation id: `chatwoot-conv-<id>`, unchanged from Botpress. chatwoot-actions' `/botpress/response` already parses it.
  - User id: `chatwoot-user-<id>`.
  - Idempotency key: `cw-msg-<messageId>`.
  - `user.name` comes from `senderName`, and `user.phone` from `senderPhone`.
  - `user.attributes` carries `chatwootConversationId` (a number), `chatwootUserId`, `inboxId`, `isVoiceNote` and `voiceTranscribed`.

**Outbound: Bridge webhooks to the router.**

- `message.created` with text: `POST {routerBaseUrl}/botpress/response`, header `x-botpress-secret: routerSecret`, body `{ "conversationId": "chatwoot-conv-<id>", "text": "…" }`.
  - Choices, cards and other rich payloads are sent as their text and links (`cardsAsText`). chatwoot-actions posts plain text only.
  - A non-2xx answer returns 502, so the Bridge retries in order.
  - When chatwoot-actions refuses a reply (`skipped: conversation_resolved`, …), that is a 200, and the reply is dropped, as it is today.
- `typing`: ignored. chatwoot-actions has no typing route.
- `handoff.requested` (the generic `handoff` tool): `POST {routerBaseUrl}/botpress-cloud` with `{ conversationId, summary, resolvedReentry: true, source: "wakeelk" }`. chatwoot-actions then infers the department from the summary, or uses operations. An agent behind a router is expected to use its own HTTP hand-over (§3), but this keeps the generic tool working.
- `error` that is not retryable: the same `/botpress-cloud` call, with the summary "تعذر على المساعد الرد على العميل، يرجى المتابعة." and department `operations`. Botpress showed the customer an English "Sorry, an error occurred". Now a person picks the conversation up.

### 2. The inactivity note

- After every outbound bot message on a router pair, the adapter sets a timer: `inactivity:<pair>`, a Redis sorted set scored by due time (in memory without Redis). Every inbound customer message cancels it.
- A poller runs every 15 s. It claims due entries (`ZREM` succeeds, so only one claims), then reads the Chatwoot conversation with `chatwootToken`.
- If the conversation still has the `inactivity.label` label (`needs-bot`) and is not resolved, the adapter posts `inactivity.note` as a private note and sets status `open`. This is the Botpress Timeout flow.
- If the label is gone (Fahd handed over, or a person took the conversation) or the conversation is resolved, nothing is posted. Botpress posted a second, misleading "customer stopped answering" note after every hand-over.
- `minutes` is 1–60. Without `inactivity` there is no timer.

### 3. Bound fields on HTTP tools

`HttpToolSpec` gains an optional `bind`. Its values follow ADR-107's header-value pattern (`{ "endUser": "credential" }`), so a builder learns one way to say "from this user":

```json
"bind": {
  "conversationId": { "endUser": "attribute", "key": "chatwootConversationId" },
  "phone": { "endUser": "phone" },
  "resolvedReentry": { "value": true }
}
```

- `endUser` is one of:
  - `name`, `email`, `phone` or `locale` (the stored profile fields);
  - `attribute` with a `key`, one level of `user.attributes`;
  - `conversation`, the external conversation id.
- `value` is any JSON up to 1,000 characters.
- **The model never sees a bound field.**
  - The schema refuses a `bind` key that also appears in `input.properties`.
  - The runtime merges bound values into the tool's input after the model's input is validated, and bound values win.
  - A `{field}` placeholder in the path can be bound too.
- The values come from the end-user record the worker already loads for ADR-107 §1, in the same transaction.
- A bound `endUser` value that is missing fails the call as a value: `agent_bound_field_missing` (409), "This conversation has no <field> from its channel", fix "Check that the channel sends it, for example the adapter's user attributes". The model tells the user, and the turn goes on. In Studio test chat the values come from the test user's attributes.
- Bound values are not secrets. They appear in the run's tool input preview like any other input.
- The Studio's HTTP tool editor shows bound fields as read-only rows, "From the user: phone".

### 4. A fast model for small talk in v2

- `ModelSpec` gains `fast`, a registry id that is optional and may not be a Sol model.
- When an agent has `fast` and the turn's text is small talk, the first model call of the turn goes to `fast` **with no tools bound**. Its text is the reply.
- Small talk is `isSmallTalk`, moved as is from `packages/autonomy/src/reasoning.ts` to `packages/agents`: greetings, thanks, goodbyes, "my name is …", with the same closed lists.
- Anything else goes to the agent's model, so the fast model can never state a fact or call a tool (ADR-073's lesson).

## Consequences

- **Fahd goes live with one environment change on chatwoot-actions** (`BOTPRESS_WEBHOOK_URL`), one router pair on the adapter and one agent secret. Every token is reused:
  - `WEBHOOK_SECRET` becomes the router pair's `routerSecret` and Fahd's agent secret `CHATWOOT_ACTIONS_SECRET`;
  - `CHATWOOT_API_TOKEN` is the pair's `chatwootToken`.
  - The Chatwoot token hard-coded in Botpress's flows is not used anywhere. Whether to revoke it is Eyad's call.
- **Rollback** is setting `BOTPRESS_WEBHOOK_URL` back while the Botpress bot is still deployed.
- **Behaviour that stays identical:** the bot gates, voice transcription, broadcast skip, resolve checks, department routing, business hours, queue and after-hours messages, label removal and the "📝 ملخص فهد" note. All of it is still chatwoot-actions' code.
- **Behaviour that changes on purpose:**
  - no inactivity note after a hand-over;
  - an Arabic hand-over to a person instead of an English error;
  - the staff email moves to chatwoot-actions with a correct subject (a separate change in that repository).
- The adapter now speaks one customer-built protocol. It is small (two routes), it keeps the Chatwoot-facing rules where they are, and the same shape serves any team that already fronts Chatwoot with a router.
- No migration. Contract additions: `bind` and `fast`, optional. No existing spec changes meaning.
- Open: `chatwoot-actions` keeps its in-memory 5-minute de-duplication. A redeploy during a burst could forward a message twice. The Bridge idempotency key `cw-msg-<id>` absorbs that.

## Tests (written first)

- **Adapter:**
  - a router message reaches the Bridge with the mapped ids, user and idempotency key, and is answered `202` before the Bridge call ends;
  - a `message.created` reaches `/botpress/response` with the secret header and the `chatwoot-conv-` id;
  - 5xx from the router gives 502;
  - `handoff.requested` and a non-retryable `error` reach `/botpress-cloud`;
  - the inactivity timer fires once, is cancelled by a customer message, posts nothing when `needs-bot` is gone or the conversation is resolved, and survives a restart with Redis;
  - an unknown pair id is 404;
  - the agent-bot pair behaves exactly as before.
- **Contracts:** `bind` parses; it rejects a field that is also in `input.properties`, an unknown `endUser` source, an `attribute` without a `key` and a value that is too long. `fast` refuses Sol. OpenAPI and Studio schema agreement.
- **Agents runtime:**
  - bound values reach the HTTP request body, path and query;
  - the model's schema has no bound field;
  - a model that writes a bound field anyway is overridden;
  - a missing value gives `agent_bound_field_missing` as a tool failure.
  - Small talk goes to `fast` with no tools, and a question goes to the main model. This is the table from ADR-073, in Arabic, Egyptian, Gulf and English.
- **Worker, real Postgres:** attributes stored by the Bridge fill bound fields; a two-tenant check (another workspace's user never fills a field).
