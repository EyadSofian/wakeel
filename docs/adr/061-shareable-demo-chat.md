# ADR-061 — A shareable demo chat page for a published bot

Status: accepted (Eyad chose this option in chat on 2026-11-29: "صفحة تجربة جديدة"; details for review in the PR) · Date: 2026-11-29 · Task: 15.7 (Engosoft agent MVP)

## Context

Eyad needs a link that someone outside the Studio can open to talk to a bot: the Engosoft agent MVP is to be shown to people who have no Studio account. The Studio emulator (ADR-025) needs a signed-in builder with `bot.update`. The Chatwoot widget path (task 14.2) works, but Chatwoot shows cards as links, and the MVP's prices are cards with a button.

The product thesis rules out native channels (§5 "Never"). This page is not a channel: it is a test surface that talks to the public Bridge API like any other Bridge client, the same way `examples/bridge-receiver-node` is a reference receiver.

## Options

1. **Open the Studio emulator to anonymous visitors.** It would put an unauthenticated path into the Studio API and into every builder route it calls. No.
2. **The Chatwoot widget on a page.** It exists today, but cards become links, and every demo needs a Chatwoot inbox.
3. **A small `apps/demo` service** *(chosen)*: a server that holds one bridge key and serves one chat page at a secret path, proxying the visitor's messages to `POST /v1/bridge/conversations/{id}/messages` with `Accept: text/event-stream` and streaming the Bridge events back. The page renders them with the same `@wakeel/ui` conversation components as the emulator.

## Decision

- **Deployable:** `apps/demo`, Node 22 and Fastify, plus a static page built with Vite. It needs no database, Redis or object store. Its environment holds `DEMO_API_URL`, `DEMO_BRIDGE_KEY` and `DEMO_PATH_TOKEN`.
- **Path:** the page lives at `/try/<DEMO_PATH_TOKEN>`. Every other path, including the API under a wrong token, answers 404 with no body, so a guessed URL learns nothing. The token is at least 24 random characters. There is no login: Eyad decided on 2026-11-29 that this internal test link is not to ask for a code. The secret path is the only gate.
- **Not indexed:** `X-Robots-Tag: noindex, nofollow`, a `robots.txt` that disallows everything, and `Referrer-Policy: no-referrer` so the token does not leak through links the bot sends.
- **Conversations:** the browser keeps a random conversation id and visitor id in `localStorage`; "New conversation" makes new ones. The server never trusts a conversation id from the client beyond using it as the Bridge external id, which the bridge key already scopes to its own connection.
- **Abuse limits:** per IP, 20 messages a minute and 300 a day, and 4,000 characters a message (well under the Bridge's 16 KB). Over the limit is a problem document with `rate_limited`.
- **Metering:** these are real Bridge turns on the connection the key belongs to (`mode: live`), so they are counted like any other live traffic. A demo is not an emulator session.
- **Security headers:** a strict CSP (`default-src 'self'`; no inline script), `frame-ancestors 'none'`, and the bot's text rendered only through the shared Markdown renderer, never as HTML.

## Consequences

- One more small service to deploy; it can sit on any host that can reach the Bridge API.
- Anyone holding the link can talk to the bot and see what its tools return. For the Engosoft MVP that includes HR, CRM and finance data, because Eyad asked for every workspace tool in the internal test. Rotate `DEMO_PATH_TOKEN` (and redeploy) to cut off a leaked link, and take the page down after the test. Before any customer sees the page, the bot must lose its internal tools (the thesis' split into a customer bot and an internal bot), because a public chat with private-data tools is the "lethal trifecta" the production stack reference warns about.
- A later "share a test link" feature in the Studio can reuse this service with per-link tokens; that is not part of this ADR.
