# ADR-093: Page cards in agent replies

**Status:** proposed · Date: 2026-12-13 · Task: p28-1 · Amends: ADR-070 (finished pictures in deltas), ADR-079 (agent runtime), ADR-087 (knowledge layer), ADR-091 (streaming)

## Context

Eyad asked for replies that feel intelligent and visual: when the agent talks about a course, product, service or branch that has a page on the company's site, the reply should show that page's picture, title, a short line (price or date when the page has one) and a link.

Every customer's site is different, so this cannot be per-customer code. The Engosoft course bot did it in the old engine with hand-written card definitions and a `:::say image` line in the node's instructions (ADR-070, ADR-075). Studio v2 agents (ADR-079) are built from a website and files, and have nothing like it.

What exists today:

- **Ingestion.** The crawler fetches every page through egress (PR #257). `parseHtml` keeps the article text and throws the rest of the page away, including `og:*` tags and JSON-LD.
- **Retrieval.** `kb.search` returns passages with `documentId`, `title` and `uri`. The agent runtime keeps only `text`, `source` and `score`.
- **Contract.** The Bridge already has `card` and `carousel` messages (`CardBody`: title, subtitle, imageUrl, up to five actions). `@wakeel/ui` renders both, and the Chatwoot adapter sends them as `content_type: cards`.
- **Streaming.** Text streams as `message.delta` at a steady pace (ADR-091). A finished picture may ride on a delta so it shows before the reply ends (ADR-070).

The risk to avoid is a model that "remembers" a link or picture. A card must only ever point at a page the company put in its knowledge base.

## Options

**How the agent chooses cards**

1. **A `show_cards` tool.** Explicit, but every reply with cards costs one more model call: the model calls the tool, then has to be asked again to answer. With auto-retrieval most answers take one model call today, so this would roughly double reply time for exactly the answers Eyad wants to look good.
2. **Match titles in the answer after it is written.** No model cost, but fragile: the answer says "CFM", the page title says "Certified Facility Manager (CFM) | Engosoft". It also cannot show anything until the text is done.
3. **A card tag in the answer** *(chosen)*. Each passage from a page that can be shown carries a short code. The model writes `[[card:CODE]]` where the page belongs. The server takes the tag out of the text and resolves the code to a card from the turn's own search hits. No extra model call; the card is known the moment its tag is complete, so it can be sent before the text ends. This is how citations already work in the old engine (`[[c1]]`, mapped at the persistence boundary).

**Where the picture is loaded from**

1. **Hotlink the page's own `https` image, without a referrer** *(chosen)*. Nothing new is fetched by our servers. The visitor's browser loads the picture from the same site the card links to.
2. **Proxy through an API route that fetches via egress.** Hides the visitor's address from the company's site and survives a slow image host. It also turns every reply into server fetches of tenant URLs, needs a cache, size and type limits, and a new public route to secure. Chatwoot and other channels fetch `media_url` themselves anyway, so they would not use it.
3. **Download at ingestion into the object store.** Same benefits as 2, plus storage per page and a signed URL scheme for every channel.

The company is the data controller of its own site, and the visitor is about to open that site through the card's link. So hiding the address from it buys little. Options 2 and 3 stay open if a customer's content security policy or a slow image host makes them necessary. They would add a new ADR.

## Decision

### 1. Captured at ingestion

`parseHtml` reads page metadata **before** Readability (Readability changes the document). The result is `ParsedDocument.page`. The parse stage stores it at `kb_documents.meta.page`, parsed with the contract's `PageMeta` schema on write and on read.

No migration: `meta` is an existing jsonb column on a table that already has RLS forced and two-tenant tests.

| Field | Source, first that is present |
|---|---|
| `url` | `<link rel=canonical>`, `og:url`, the fetched URL |
| `title` | `og:title`, JSON-LD `name`, `<title>`. Site-name suffixes are cut: `" \| Site"`, `" - Site"`, `" – Site"`, when they match `og:site_name` or the host |
| `description` | `og:description`, `<meta name=description>`, JSON-LD `description` (≤ 300 characters, whitespace collapsed) |
| `image` | `og:image` (`:secure_url` first), `twitter:image`, JSON-LD `image`, the first meaningful `<img>` in the page body |
| `imageAlt` | `og:image:alt`, the chosen `<img>`'s `alt` |
| `kind` | JSON-LD `@type`: `Course`, `Product`, `Event`, `LocalBusiness` (and its subtypes such as `Store` or `Restaurant`), `Service`. Otherwise `page` |
| `price` | JSON-LD `offers` (`price` or `lowPrice`, and `priceCurrency`); `product:price:amount` / `:currency` |
| `startDate` | JSON-LD `Event.startDate` or `Course.hasCourseInstance.startDate`, kept as an ISO date |
| `siteName` | `og:site_name`, else the host |

Rules:

- **URLs** are resolved against the page URL and kept only when they are absolute `https`, at most 2,048 characters, and not `data:`. An `http` picture is dropped rather than upgraded: a page that serves it over `http` may not serve it over `https`. A card without a picture is never shown (§2).
- **The first meaningful `<img>`** skips:
  - SVGs, icons, logos, sprites, avatars, spinners, placeholders and tracking pixels (by file name, class, id or alt);
  - images declared smaller than 200 × 120;
  - anything inside `header`, `nav` or `footer`.
- **JSON-LD** blocks are parsed with `JSON.parse` inside a try. A block that fails is skipped. `@graph` is walked. Nothing in it is executed.
- **Plain HTML uploads** (no page URL) keep only absolute `https` URLs found in the file.
- **PDFs, Word files and text** get no page metadata in this change. A catalogue PDF with pictures is a later step.

### 2. How the agent chooses cards

**Hits carry the page.** The search candidates' SQL adds `d.meta->'page'`, so `Passage.page` travels with every passage, with no second query. The agent's `KnowledgeHit` keeps `documentId` and `page`.

**Only showable pages get a code.** A page is offered as a card only when its `page` has a `url`, a `title` and an `image`. Its code is the last six characters of its document id, the same in every turn. A code seen in an older turn's history either resolves to the same page or not at all. Passages read:

```
[2] (Certified Facility Manager) card: 7k2m9q
```

**Each knowledge entry has a `cards` switch.** `KnowledgeSpec.cards` (boolean, default `true`) is shown on the knowledge entry in Studio. When no entry has cards on, no codes are written and no rule is added. This is not a tool: the model's tool list is unchanged (CLAUDE.md §9).

**One fixed rule is added to the system prompt** when cards are on. The text is static, so the cached prefix is unchanged between turns. No knowledge base text ever enters the system prompt.

> When a passage has a card code and your answer is about that specific course, product, service, event or branch, write `[[card:CODE]]` on its own line right after the first sentence about it. At most three, only for what the person asked about, never for general information.

**The server resolves every tag** (`packages/agents`, `CardLedger`):

- The ledger is filled only from the turn's own search hits: the tool and auto-retrieval, main agent and specialists. Each hit already passed the bot boundary, the workspace's RLS and the caller's access groups (ADR-087 §4).
- An unknown code is dropped silently: invented, from another tenant, or from a page with no picture. It is recorded in the trace as `card_dropped`.
- Duplicates are dropped, by document and by URL.
- At most **3 cards per message**.
- **A picture shared by two or more pages offered in the same turn** is treated as the site's default image (a logo or banner). Those pages are not offered as cards in that turn.

So a link or picture that is not in this agent's knowledge base cannot appear: the card is built from the stored `PageMeta`, never from text the model wrote.

### 3. The contract

The existing `card` and `carousel` messages are used. One card is a `card` message, two or three are a `carousel`. `CardBody` gains one optional field:

```ts
/** ADR-093: the knowledge base page this card shows. Absent on cards written by a builder. */
source: z.object({ kind: z.literal("kb_page"), documentId: DocumentId }).optional()
```

A page card is:

- `title`: the page title.
- `subtitle`: one short line, the first that the page has:
  - price and currency, with the date after a `·` when both exist;
  - the start date;
  - the description, cut at a word to 140 characters.
- `imageUrl`: the page picture.
- `actions`: one `url` action. Its `label` is the site's host name (`engosoft.com`), so it needs no translation. Its `value` is the page URL.

`message.delta` gains optional `cards: CardBody[]` (1–3): the finished cards attached to the text message being written. Like `image` (ADR-070), it is SSE only, ephemeral and best-effort. The `message.created` that follows replaces it.

All changes are additive. Old clients ignore `source` and `cards` and still get the `card` or `carousel` message.

The Bridge OpenAPI file (`docs/04-contracts/bridge-api.openapi.yaml`), `docs/04-contracts/message.ts` and `event.ts`, and their agreement tests change together.

### 4. Streaming

- **Tags never reach the screen.** The runtime filters the model's tokens per step:
  - a complete `[[card:…]]` tag is removed;
  - an unfinished `[[`… at the end is held back until it either completes or turns out not to be a tag (at most 24 characters);
  - the line the tag stood on is removed with it.

  Token events, deltas, the run view and the final stored text all get the filtered text.
- **A card is sent as soon as its tag is complete,** as a finished block. A new run event `cards` (`stepId`, `cards`) is emitted at once. The worker's delta for that step then carries `cards` on every delta. Cards are never half-sent: a card is a whole `CardBody` that has passed the schema.
- **Stored after the text.** When the model step ends, the text message is stored first, then the card or carousel message, in the same order the outbox sends them.
- **No reflow.** Clients draw a step's cards in a slot *below* its text bubble. Cards that arrive mid-stream appear under the text that is still growing; nothing above the reader moves. When `message.created` replaces the partial, the stored card message sits in the same place: it is the next message after the text.

### 5. Security and privacy

- **No new outbound fetch.** Our servers fetch nothing for cards. Ingestion reads only the HTML the crawler already fetched through egress (CLAUDE.md §9).
- **Only `https` URLs,** checked at ingestion and again by `HttpUrl` on the message. This means no mixed content in the Studio, the demo page or a customer's site.
- **Pictures load with `referrerpolicy="no-referrer"`,** so the company's site does not learn which conversation page showed the card. The `Picture` component already does this.
- **Titles, descriptions and the site name are tenant data.** They render as text with `dir="auto"`, never as HTML, and are never put in a system prompt.
- **Card codes are not secrets.** They select only among the turn's own hits, so guessing one gains nothing.
- **Tenant isolation is unchanged.** Page metadata lives in `kb_documents` and arrives only through the existing tenant-scoped search. A two-tenant test covers it.

### 6. What each channel renders

| Channel | Rendering |
|---|---|
| Studio test chat and dock (`@wakeel/ui` transcript, chat look) | A compact page card under the bubble: the picture at a fixed 16:9 ratio, the title (2 lines), the short line, and the host as a link. Two or three cards are a swipeable row. A picture that fails to load twice leaves a title card with no empty frame |
| Demo widget (`apps/demo`) | The same `@wakeel/ui` component in the chat look. The transcript text keeps titles and links for copy and history |
| Chatwoot adapter | `content_type: cards` with `media_url` and a link action, as today. `content` becomes `title — url` per card, so Chatwoot channels that drop rich content (WhatsApp, email, SMS inboxes) still show the link |
| Bridge clients (SSE and webhooks) | The `card` or `carousel` message, with `source`. A client that cannot render cards should show `title` and the action URL; the OpenAPI description says so |

## Consequences

- An agent built from a website shows cards with no setup. A builder can turn them off per knowledge entry.
- Each passage line costs about 5 more prompt tokens for a showable page. No extra model call.
- Cards appear while the text is still streaming, usually right after the first sentence about the item.
- Pages crawled before this change get metadata on their next sync. Re-sync is cheap for unchanged pages: the fetch stage skips them by content hash. So the parse stage re-runs **only when the content changed**. To backfill page metadata, a KB must be re-indexed (the existing "Re-index" action), or wait for pages to change.
- **AI layer (ADR-056).** This changes `packages/retrieval`, `packages/agents` and the worker's ingestion.
  - Offline: extraction unit tests on Arabic and English fixtures, ledger and tag-filter tests, and a runtime test with the fake model.
  - **Needs the model-backed gate before merge:** whether the real reply models write tags only for the item asked about. Precision measured on the Engosoft set: a card shown is about the item asked; target ≥ 0.9. Also tag placement, and no change to answer quality on the existing retrieval and answer suites.
- **Open for Eyad:**
  - whether `cards` should default to on for agents that already exist (this ADR says yes);
  - whether to proxy pictures later (option 2) for customers who require it.
