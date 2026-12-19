# ADR-122: Page cards without the page's price

**Status:** proposed · Date: 2026-12-18 · Task: p47-1 · Amends: ADR-093 (page cards in agent replies)

## Context

Eyad asked for Majed, Engosoft's website agent, to look more professional: when it recommends a course it should show the course's picture and page, not only a link in the text. ADR-093 already does this: a knowledge base filled from the course pages gives the agent card codes, and the reply shows a card with the page's picture, title, one short line and the link.

ADR-093 §3 fills that short line with the page's **price** when the page has one (schema.org `Offer` or `product:price`). Engosoft's course pages carry a price in Egyptian pounds (for example "6,000 EGP" on the HVAC page). Majed's business rule, kept from the Botpress bot, is that it never states a price in the chat: visitors come from Egypt and the Gulf, prices change with offers, and the page itself shows the current price in the visitor's currency. A card that prints "6,000 EGP" to a Saudi visitor breaks that rule, and the model cannot stop it because the card is built by the runtime, not written by the model.

On 2026-12-18 Eyad chose cards without the price.

## Options

1. **Strip prices at ingestion for a knowledge base.** The price is then gone for every agent and every future use of that base. It also changes what is stored, not what is shown.
2. **A switch on the agent's knowledge entry** *(chosen)*. `KnowledgeSpec.cardPrices`, default `true`. With `false`, cards built from that entry's hits leave the price out. The line falls back to the date, then the description, as ADR-093 §3 already does for a page with no price.
3. **A workspace setting.** Too wide: one workspace can have an agent that should show prices (a shop) and one that must not.

## Decision

- `KnowledgeSpec` gets `cardPrices: boolean`, default `true`, so every existing agent keeps today's cards.
- The card ledger records, per offered page, whether its entry allows prices. `pageCard(documentId, page, { price: false })` drops the price from the short line. Nothing else on the card changes: picture, title, link and the "only from this turn's hits" rule (ADR-093 §2) are unchanged.
- Both ways a page can be offered take the switch: the `search_<name>` tool and auto-retrieval.
- This slice adds no Studio control. The field is part of the agent document, so it travels with the draft, publish, export and import. A toggle under "Show page cards" in the knowledge settings is the next Studio step, with its screenshot review.

## Consequences

- A business that never quotes prices in chat can still show visual cards.
- The price is still in the passage text the model reads. The instructions remain the guard for what the model writes; this switch only governs what the runtime adds.
- Existing documents and specs need no migration; the default keeps today's behaviour.
