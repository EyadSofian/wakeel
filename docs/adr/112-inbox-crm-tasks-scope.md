# ADR-112: Wakeelk gets its own inbox, contacts, deals and tasks

**Status:** proposed (2026-12-17). Needs Eyad's written acceptance before any code (CLAUDE.md §3).
**Owner input:** Eyad, 2026-12-17: "I agree that we keep connecting to any other inbox (Chatwoot, Bridge) and that we also have our own inbox. Contacts live at workspace level. Start with the inbox, then CRM and tasks, because the core is already in hand. After that we talk about the WhatsApp Cloud API."
**Changes:** product thesis §1, §2, §5 and the "Product" list in `CLAUDE.md` §9. Adds ADR-113 (data model), ADR-114 (channel layer) and ADR-115 (CRM and tasks).
**Builds on:** ADR-005 (Bridge), ADR-079 (agents on LangGraph), ADR-110 (agents behind Chatwoot), ADR-085 (plans and quotas), ADR-092 (one dashboard system).

## Context

Thesis §1 says Wakeelk "is not a helpdesk, not a channel aggregator", and `CLAUDE.md` §9 forbids "native channel integrations, an agent inbox, or general workflow-automation features". The reasoning in 2026-11 was that customers already own an inbox (Chatwoot) and that the brain is the product.

Two things changed:

1. Eyad wants Wakeelk to be a complete platform: agents, an omnichannel inbox, a CRM with deals, and tasks, so a business runs its customer conversations and sales in one place.
2. Avenor CRM (Eyad's other product) already holds the business rules for exactly those three areas, tested and in Arabic. The rules are portable; the .NET code is not (different stack, Keycloak, its own tenancy). We take the rules and rebuild them on our stack.

The thesis' own falsifier (§8) named this: "builders ask for native WhatsApp within the first month. Then the product is an inbox competitor". That is now a decision, not a risk.

## Options

- **A. Stay bridge-only.** Keeps scope small. Does not give Eyad the platform he asked for. Rejected.
- **B. Add a native inbox, CRM and tasks next to the Bridge (recommended).** The Bridge and the Chatwoot adapter keep working for customers who own an inbox. The native inbox is one more Bridge client, in process. Agents stay channel-agnostic.
- **C. Replace the Bridge with the inbox.** Breaks Engosoft's four live bots (ADR-110) and the thesis' strongest wedge. Rejected.
- **D. Embed Chatwoot as the inbox.** Fast, but the CRM link, the AI-as-handler model and Arabic quality would depend on a third-party schema. Rejected, and Chatwoot's licence mix makes vendoring unwise anyway.

## Decision (B)

1. **Wakeelk includes an omnichannel inbox, workspace-level contacts, a deals CRM and tasks.** They are first-class products inside the existing workspace, plan and permission model.
2. **The Bridge API and `apps/adapter-chatwoot` stay supported and unchanged.** A workspace may use the native inbox, an external inbox, or both on different agents.
3. **The agent runtime does not learn about channels.** The native inbox talks to agents through an internal Bridge connection (ADR-114). Handoff, resume, streaming and traces behave exactly as today.
4. **Rules come from Avenor; code does not.** We port the rules and the lessons (cycles, handler, routing order, window checks, send-time re-validation, stage requirements, next-step rule, reminder-once), written fresh in TypeScript, hand-written SQL, zod contracts and the Studio dashboard system. No Avenor file is copied.
5. **What we do not take from Avenor:** Keycloak and its token model, Aspire, the Python AI service, marketing, bookings, documents, insights, its billing, Meta lead ads. Imports, merge contacts, branches, TikTok, SMS and the cost ledger are deferred (see below).
6. **Order of work**, each phase a stack of small PRs, in this order:

| Phase | Scope |
|---|---|
| 37 | These four ADRs (this PR, 🔒). |
| 38 | **Inbox core:** contacts (minimal), channel connections, web chat and a simulator channel, conversations and cycles, messages, notes, claim, assign, resolve, snooze, AI as handler with handoff and Resume AI, realtime, the Inbox screens in Studio. |
| 39 | **CRM and tasks:** companies, labels, custom fields, pipelines, deals, line items, stage history, tasks and reminders, the agent tools, the Deals and Tasks screens. |
| 40 | **WhatsApp Cloud API** (design discussion with Eyad first; ADR-116). |
| 41 | Instagram, Messenger, Telegram, email. |
| 42 | Team workflow: teams, routing rules, capacity, availability, business hours, SLA clocks, snippets, saved views, follow-up sequences, reports. |

7. **What stays "never".** General workflow automation (n8n-style builders) and a channel marketplace stay out. Bulk marketing campaigns and broadcasts are out of scope for now: the inbox serves conversations, not blasts.

## Doc changes once accepted

- `docs/02-product-thesis.md` §1 and §5: rewrite "not a helpdesk, not a channel aggregator" to say Wakeelk has an inbox built for agent-and-human conversations and a sales CRM; move "Never" to the list in point 7.
- `CLAUDE.md` §9 Product: replace the first line with "Never build general workflow-automation features, broadcast campaigns or a channel marketplace."
- `docs/03-architecture.md`: add §18 Inbox, CRM and tasks pointing to ADR-113 to 115.
- Each is a separate small PR after acceptance, with a line under "Doc corrections".

## Consequences

- **Support and uptime load rises.** An inbox is used by people all day. The Hostinger single host (ADR-111) is a single point of failure for staff, not just for bots. Backups and the restore drill move from nice to required before the first paying inbox tenant.
- **New risks:** Meta policy on AI replies on business numbers (ADR-116 will check before WhatsApp), media storage growth, and a second public webhook surface to secure.
- **Plans (ADR-085)** gain limits: channel connections, inbox seats, contacts and stored media. Numbers are set in Phase 38 with Eyad; nothing is enforced before that.
- **The 🔒 rule applies** to the channel webhook intake, outbound dispatch and any new public endpoint.
- **Metering:** a native inbox conversation counts like a live conversation. Simulator and emulator traffic never count (`CLAUDE.md` §9).

## Questions for Eyad

1. Accept B as written, including the new "never" list in point 7?
2. Adding an `agent` workspace role for inbox and CRM staff (ADR-113 §6) is recommended. Accept?
3. Deferred for now (not dropped): merge contacts, imports, branches, TikTok, SMS, cost ledger. Accept?
