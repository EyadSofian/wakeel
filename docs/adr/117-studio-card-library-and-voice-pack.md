# ADR-117 — Studio card library, developer cards and Voice Pack

**Status: accepted.** Eyad approved ADR-117 in writing on 2026-12-17 and asked to implement the HTTP/MCP Card Builder and workspace library first, followed by the Voice Pack. Workspace publishing, execution permissions, and media delivery require human review.

## Context

The v2 Studio already adds HTTP and MCP tools from Build. ADR-109 pins selected MCP input schemas at save time, ADR-107 separates credentials from model inputs, and ADR-079 defines explicit agent tools, approvals and run traces. Build has a searchable component panel and an inspector (ADR-086, ADR-089, ADR-101). It has no reusable workspace card definitions, declared output settings, or single-card test endpoint. In this proposal a card is a Studio component backed by an explicit capability on a v2 agent.

The Bridge can carry a file, and the Chatwoot setup in ADR-110 describes voice-note transcription in its upstream service. Neither provides the end-to-end Voice Pack described here. Native Inbox and CRM have a separate open decision in ADR-112 through ADR-115. The workspace card library can start with the existing external integration path.

## Options

1. **Extend the built-in list with individual integrations.** This gives builders a fast start and requires a release for each new reusable card.
2. **Add a workspace library and a Developer area over HTTP/MCP, then ship a Voice Pack.** Recommended. The first developer workflow reuses the current tool execution and gives builders a catalog of tested, reusable cards. Voice gets a separate delivery decision.
3. **Start with a TypeScript SDK and Marketplace.** This gives developers more control but brings package compatibility, code isolation and distribution review into the first release.

## Recommended scope

### Add component and Developer

- Keep Build’s existing panel, search, inspector, drag and keyboard interactions and design tokens. Add **Library** for ready-to-use cards and workspace packs, and **Developer** for **Create card** and workspace publishing. Each library entry explains what it does, what connection or capability it needs, and whether it can write or send. Unavailable entries explain the missing setup. Only show cards that have a working implementation.
- Start **Create card** with HTTP API and one pinned MCP tool per card. The developer names the card, declares inputs and outputs, and specifies which fields the builder configures in the inspector. Generate the form from supported field definitions. Use the selected MCP tool's pinned input schema and ask the author to declare the card's output contract when needed.
- **Test** validates both ends against the declared shapes. Use fixture responses for write/send tests so an editor can verify configuration without contacting a customer or changing a record. For a read-only live test use the existing egress path, the workspace's authorized connection and explicit user action. **Publish to workspace** makes a tested version available only in that workspace. When added, a card binds to a specific version and becomes an explicit tool on the agent. Updating the catalog leaves saved agents on their selected versions until a builder tests and applies an upgrade.
- Reuse workspace secret references and bound fields. Labels, manifests, prompts, test results and traces carry no credential values. Write/send cards expose their action and require the existing approval mechanism when policy requires it. A write or send declaration needs a permission decision and an idempotency strategy. An approval-gated card can only run where the existing runtime can present and resume that approval.
- Show a card's selected version, status, duration and safe failure details in **Runs**. Show cost when metering supplies it and mark it unavailable otherwise. Use the existing test/eval mode exclusions for billable conversation usage.
- Keep a pack private to its workspace first. A pack groups explicit card versions, for example **Voice** or **Odoo** with **Search courses** and **Get cohorts**. Later work can define a TypeScript manifest for card identity, version, inputs, outputs and permissions, with custom code confined to the existing sandbox boundary. Partner distribution and a Marketplace require a separate decision on review, compatibility, updates and ownership.

### Voice Pack

- First workflow: transcribe an inbound voice note, then use the existing agent and knowledge paths to answer. Default to text. When the recipient asks for audio, **Generate voice** produces a file for the answer, while **Send audio** delivers the file on a supported channel. If synthesis or delivery fails, use the same answer as text and record the failure. Replaying a send must avoid duplicate delivery.
- **Generate voice** takes text, a preset voice and an optional dialect preference where supported. It returns an audio file reference and duration. **Preview** plays generated audio in Studio without sending it. **Transcribe voice note** returns transcript text for the agent and can carry a detected language when the provider reports it. **Translate and dub** and a standalone **Detect language** are later additions. Live calls are a separate phase.
- The audio follow-up decision must select a currently supported provider and define the media contract, channel capability checks, storage and retention, duration and spend ceilings, disclosures and metering. Use Egyptian, Gulf and Arabic–English samples to verify that transcription preserves the information needed to answer and that preset voices are intelligible. Disclose generated speech to recipients. The current OpenAI guide announces a transition away from its existing Speech API models, so this proposal leaves the provider and endpoint open. [OpenAI text-to-speech guide](https://developers.openai.com/api/docs/guides/text-to-speech)

### Architect and integration assistance

- When a setup request hints at customer records, an inbox or order data, the existing Architect can ask whether the builder wants to connect a CRM, ERP or inbox. Ask within its existing clarification flow. Offer relevant library cards for the selected system and a link to the existing setup surface. Show the planned changes for review before applying them. Setup neither accepts pasted secrets nor grants an agent an undeclared tool.
- Start external systems with configured HTTP/MCP cards. Prioritize an Odoo lookup and Chatwoot assistance for summaries, assignment or internal notes. Recommend read actions first. Sending a reply, assigning a thread or changing a CRM record has a visible effect and follows the write/send policy. Context tied to a conversation or record must come through the existing bound fields or the integration's authorized context.
- Native Inbox and CRM assistance depend on the accepted versions of ADR-112 through ADR-115. The initial experience can cover the external Chatwoot path and configured CRM/ERP tools without depending on PR #335.

### Later library entries

| Group | Candidates |
|---|---|
| Voice | Translate and dub, Detect language |
| Media | Generate image, Analyze image, Extract text from image or PDF, Resize image, Compress image, Generate captions |
| Documents | Generate PDF, Fill template, Extract fields, Summarize file, Export CSV. Quotes use an approved template and authoritative prices. |
| AI and knowledge | Extract JSON, Classify intent, Translate, Search knowledge with sources, Compare sources. A catalogue and Odoo disagreement is shown with both sources. |
| Apps and data | Google Sheets lookup and append, Calendar availability and booking, Generate payment link, Invoke a configured n8n or Make workflow |
| Utilities | Validate input, Map fields, Switch, Wait, Retry or fall back, Run subflow. New control flow requires a runtime decision. |

## Consequences and acceptance

1. After approval, schedule the HTTP/MCP builder and workspace library as the first implementation task. Specify the workspace definition, version and test contracts and publishing roles before creating storage or routes. Verify two-tenant isolation, failed schema validation, undo and redo for additions, immutable version selection, credential redaction, and approval behavior.
2. Ship the Voice Pack after the audio decisions are accepted. Verify preview without sending, text by default, consent to voice, fallback on failure, deduplicated sends, channel support, limits and cost visibility. Use fake providers for automated tests, with separate dialect evals for release.
3. Add the Architect suggestions and external inbox/CRM assistance through the same library. Verify that declining a suggestion leaves the draft unchanged, and that any applied card remains explicit and reviewable. Connect native Inbox and CRM only after their review gate clears.
4. Every visible implementation follows the design system's existing light, dark, narrow and RTL screenshot review, including empty, loading and error states. Use Arabic and mixed-direction fixtures and verify keyboard operation.

No runtime, schema, design-token or build-plan changes are proposed for this PR itself.
