# Commercial decisions

The typed source is `apps/marketing/src/content/commercial.ts`. Pricing display, comparison rows, FAQ answers and structured data all read from it. A `production` build fails while any field marked "owner" below is unset.

## Confirmed by the owner (brief, 2026-12-01)

| Item | Value |
|---|---|
| Currency | USD |
| Standard, monthly | $600 per month |
| Annual discount | Exactly 5% |
| Standard, annual | $570 per month equivalent, **$6,840 charged once a year**, saves $360 a year |
| Plans shown | Standard and Enterprise |
| Enterprise | Custom quote ("Contact sales") on both billing faces |

Arithmetic (unit-tested in `apps/marketing/src/content/pricing.test.ts`): 600 × 12 = 7,200; 7,200 × 0.95 = 6,840; 6,840 / 12 = 570; 7,200 − 6,840 = 360.

## Not published (owner review only)

- Enterprise at $1,200 per month ($1,140 annual equivalent, $13,680 a year). Kept out of the site until approved.
- Whether the 5% annual discount also applies to custom Enterprise quotes. The site says "custom annual quote" and nothing about a discount.

## Open — owner decides before any checkout or merchant submission

| # | Question | Site behaviour until decided |
|---|---|---|
| C1 | Which features are commercially included in Standard? Suggested list is in `commercial.ts` as `proposedFeatures`. | The card lists capabilities under "Platform capabilities in preview", not as guaranteed entitlements, and says entitlements are confirmed in the order form. |
| C2 | Model spend: bring-your-own-key only, or platform-provided at a stated margin? | Copy says the platform fee does not include model provider charges; customers use their own model keys. (BYOK is implemented; platform-provided keys are not a priced product.) |
| C3 | Limits: conversations, workspaces, seats, storage, rate limits. | No limits are shown. FAQ says limits are agreed before purchase. No "unlimited" wording. |
| C4 | Hard caps and non-billable test usage as commercial promises. | Test traffic exclusion is described as product behaviour (implemented). Hard caps are not mentioned (not on `main`). |
| C5 | Support scope and response times. | "Email support at contact@wakeelk.org." No response-time promise. |
| C6 | Billing provider (Paddle, Creem or other) and merchant of record. | No checkout. Every pricing CTA goes to `/contact`. |
| C7 | Refund windows, cancellation mechanics, renewal reminders. | Refund draft states how to request and that terms are confirmed before purchase; no invented number of days. |
| C8 | Legal operator identity (individual's legal name, address if the provider requires it, phone if required). | Legal pages are drafts in preview builds. Production build fails. |
| C9 | Trial or pilot offer. | None shown. |
| C10 | Arabic site. | English only. |

## Enterprise differentiation (copy uses only these, all "to discuss")

Custom capacity and deployment requirements, onboarding and support scope, integration requirements, negotiated billing and invoicing, security review questionnaire.

## Owner review, 2026-12-01

- The hero is a full-bleed, colour-blocked stage like the supplied reference video, not a split layout.
- Integrations show the platforms' original logos, and no "Planned" or "Not supported" labels (see feature-claims.md).
- Model providers beyond Anthropic and OpenAI are offered "on request".
- Generated photography is approved, using the owner's OpenAI key.
