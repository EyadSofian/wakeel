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
| ~~C6~~ | ~~Billing provider and merchant of record.~~ **Answered 2026-12-01: Paddle. Reopened and answered 2026-12-14: Polar,** as merchant of record (ADR-106, accepted 2026-12-14). The terms and the refunds policy still name Paddle until checkout is turned on (ADR-106 §7). | Still no checkout. The **paid** CTAs go to `/contact` until C1 is decided and ADR-077 is approved; the free-trial CTA (C9) does not, because it charges nothing. |
| ~~C7~~ | ~~Refund windows, cancellation mechanics~~ — **answered 2026-12-01: 14 days from the charge; cancellation at the end of the paid period, no further renewal charged.** The policy also lists the only grounds for refusing a refund, and says no other ground will be used. Renewal reminders are still not promised (see C12). | Published in the refunds policy, as a draft until approval. |
| **C8** | **Legal operator identity.** Entity and country answered 2026-12-01: **individual / sole trader, Egypt.** The **legal name is still missing** and is the blocker for Paddle's domain review, which requires the sole proprietor's name in the Terms. Set `legalIdentity.operatorLegalName`. | Policy pages carry the draft notice and stay `noindex`; `legalIsEffective()` is false. |
| ~~C9~~ | ~~Trial or pilot offer.~~ **Answered 2026-12-10: a 48-hour free trial,** started by signing in with Google. No card is asked for and nothing renews. | The public call to action is **Take a demo**, which opens the Studio's trial screen and states the 48 hours before anything is asked for. Implemented in ADR-078 §§5, 9. |
| C12 | **New.** Renewal reminders before an annual charge: send them, and how long before. | Not mentioned in any policy. |
| C10 | Arabic site. | English only. |

## Enterprise differentiation (copy uses only these, all "to discuss")

Custom capacity and deployment requirements, onboarding and support scope, integration requirements, negotiated billing and invoicing, security review questionnaire.

## Owner confirmation, 2026-12-01 (second brief)

| Item | Value |
|---|---|
| Business type | Individual / sole trader, **not** an incorporated company |
| Country | Egypt |
| Official contact | contact@wakeelk.org |
| Transactional email | accounts@notify.wakeelk.org, via Resend |
| Billing provider and merchant of record | Polar (answers C6; was Paddle until 2026-12-14, ADR-106) |
| Refund window | 14 days from the charge (answers C7, L5) |
| Cancellation | End of the current paid period; no further renewal charged (answers C7, L5) |
| Customers | Business and professional only, not consumers (answers L9) |
| Data deletion | Proposed as 30 days after termination, **subject to technical verification**. The verification found that no workspace or account deletion path exists, so nothing is triggered by a termination. Published instead as deletion **within 30 days of a written request**. See `docs/marketing/data-deletion-audit.md` for the audit and for the four pieces of work that would make the original promise true. |

Pricing unchanged: Standard $600/month, Enterprise custom quotation.

Added 2026-12-10: a 48-hour free trial (C9), advertised as **Take a demo**. It is not a price
change and not a checkout — no amount is charged and no card is collected — so the published
figures above are untouched and the paid CTAs still go to `/contact`.

## Owner review, 2026-12-01

- The hero is a full-bleed, colour-blocked stage like the supplied reference video, not a split layout.
- Integrations show the platforms' original logos, and no "Planned" or "Not supported" labels (see feature-claims.md).
- Model providers beyond Anthropic and OpenAI are offered "on request".
- Generated photography is approved, using the owner's OpenAI key.
