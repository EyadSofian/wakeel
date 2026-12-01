# Legal review notes (internal)

The policy text in `apps/marketing/src/content/legal.ts` is original and describes only what the repository shows. It is not legal advice.

Whether it is in effect is `legalIsEffective()` in `apps/marketing/src/content/commercial.ts`, which requires four separate things: the operator's legal name, the owner's approval of the text, a review by a qualified person, and an effective date. While any of them is unset, every policy page carries the draft notice and stays `noindex`, and `missingOwnerDecisions()` lists what is missing on every production build. `apps/marketing/src/content/legal.test.ts` fails if the text ever states an undecided term as a promise, or if a placeholder stands in for the operator's identity.

## Confirmed by the owner, 2026-12-01

| Item | Value | Where it lands |
|---|---|---|
| Entity | **Individual / sole trader.** Not an incorporated company. | `legalIdentity.entityType`; Terms "Who we are", Privacy "Who is responsible" |
| Country | **Egypt** | `legalIdentity.country`; both sections above, and the governing-law section |
| Official contact | **contact@wakeelk.org** | Every policy |
| Transactional mail | **accounts@notify.wakeelk.org**, sent via Resend | Privacy "Model providers and other services" |
| Payment provider and merchant of record | **Paddle** (L6, C6) | Terms "Fees and billing"; Refunds |
| Hosting | **Railway** (L7) | Privacy, as a named processor |

## How the operator's legal name gets in

It is **not** typed into the policy text. Set `legalIdentity.operatorLegalName` in `apps/marketing/src/content/commercial.ts` to the verified legal name, exactly as it must appear in a contract, and both the terms and the privacy policy name it. Until then the sentence reads "operated by one individual trading on their own account in Egypt, whose legal name appears here once these terms take effect" — true, and naming nobody.

The name is not a secret, so it belongs in the repository rather than in an environment variable: a reader of the terms has to be able to see it. Nothing else about the operator is published. `legalIdentity.businessAddress` stays `null` unless Paddle asks for an address during verification, and no registration or tax number is published at all, because a sole trader has no company registration to show.

## Still needed from the owner

| # | Question | Where it lands |
|---|---|---|
| **L1** | **The operator's full legal name.** Paddle's domain review requires the sole proprietor's name in the Terms. **This is the blocker.** | `legalIdentity.operatorLegalName` |
| L2 | Business address and support phone, if the chosen payment provider requires them | Terms, contact page |
| L3 | Governing law and courts. **Drafted as Egypt** from the confirmed country; the section now exists and needs the owner's approval rather than an answer | Terms "Governing law" |
| L4 | Liability limit, warranty disclaimer and indemnity wording | Terms (sections not drafted) |
| **L5** | **Refund window in days, and whether cancellation ends access at the period's end or at once.** Paddle requires a stated refund policy; "confirmed in your order" is not one | `legalTerms.refundWindowDays`, `legalTerms.cancellationTakesEffect` |
| ~~L6~~ | ~~Payment provider and merchant of record~~ — **answered: Paddle.** Its buyer terms are referenced rather than reproduced | Done |
| ~~L7~~ | ~~Hosting and infrastructure providers~~ — **answered: Railway, Resend, Paddle,** now named in the privacy policy. Regions are still not stated, and no residency promise is made | Mostly done |
| L8 | Days after a subscription ends before workspace content is deleted | `legalTerms.contentDeletedAfterDays` |
| L9 | Businesses only, or consumers too. Changes the statutory-rights sentence in the refunds policy | `legalTerms.sellsToConsumers` |
| L10 | Data processing agreement, SLA: publish or not | Legal index (not linked today) |

## Already stated in the drafts (check they match how the service is run)

- The website sets no cookies and loads no analytics. The Studio sets strictly necessary session and CSRF cookies (`packages/auth`, prefix `wakeel`).
- Trace spans are deleted after 30 days by default (ADR-049).
- Model calls go to the provider the customer configures, with the customer's own key.
- Prices in USD; monthly charged monthly, annual charged once a year in advance.
- Paddle is named as merchant of record, and the terms say Wakeelk never receives or stores card details. Both become true at checkout; neither is true of a transaction today, because no checkout is live yet.
- The acceptable use policy now says in terms that Wakeelk has no bulk, scheduled or outbound messaging feature, and that building one on top of the Bridge API breaches the policy. That matches the code: open question 9 restricts turns to reactive ones plus the inactivity trigger.

## Not drafted, and deliberately so

L4 (liability limit, warranty disclaimer, indemnity) has no section. These are the clauses where wording copied from elsewhere does the most harm and where a non-lawyer guessing does real damage. The reviewer should draft them. Their absence does not block Paddle's domain review, which asks for Terms, a Refund Policy and a Privacy Policy to exist and be reachable.
