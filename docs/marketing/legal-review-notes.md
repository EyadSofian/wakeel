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
| Payment provider and merchant of record | **Polar** (Polar Software, Inc.; L6, C6; was Paddle until 2026-12-14, ADR-106) | Terms "Fees and billing"; Refunds |
| Hosting | **Railway** (L7) | Privacy, as a named processor |
| Refund window | **14 days from the charge** (L5, C7) | `legalTerms.refundWindowDays`; Refunds |
| Cancellation | **End of the paid period**; no further renewal charged (L5, C7) | `legalTerms.cancellationTakesEffect`; Refunds |
| Customers | **Business and professional only, not consumers** (L9) | `legalTerms.sellsToConsumers`; Terms "Accounts", Refunds |
| Data deletion | Approved as "30 days after termination, subject to technical verification". **The verification did not pass**; published as deletion within 30 days of a written request. See `docs/marketing/data-deletion-audit.md` | `dataDeletion` |

## How the operator's legal name gets in

Run this in a terminal, on the owner's own machine:

```bash
pnpm --filter @wakeel/marketing exec tsx scripts/set-operator-name.ts
```

It prompts for the name, so the name is never an argument and so never reaches shell history, a CI log, a process list or a chat transcript. It shows the exact sentence the terms will carry, asks for confirmation, and writes to one place only: `legalIdentity.operatorLegalName` in `apps/marketing/src/content/commercial.ts`. It refuses a placeholder, refuses to read from a pipe or a file, and changes nothing if the replacement does not apply cleanly. Running it again replaces the value rather than adding a second one.

Until it is set, the terms read "operated by one individual trading on their own account in Egypt, whose legal name appears here once these terms take effect" — true, and naming nobody.

**This value is public.** It appears in the terms of service and the privacy policy, because a reader of a contract has to be able to see who they are contracting with, and Paddle's domain review requires the sole proprietor's name in the terms. That is why it belongs in the repository and not in an environment variable: an environment variable would mean the published terms differ between a local build and production, which is the one thing a contract may not do.

Nothing else about the operator is published. `legalIdentity.businessAddress` stays `null` unless Paddle asks for an address during verification, and no registration, tax or identity number belongs in this repository at all — a sole trader has no company registration to show, and an identity document must never be committed.

## Still needed from the owner

| # | Question | Where it lands |
|---|---|---|
| **L1** | **The operator's full legal name.** Paddle's domain review requires the sole proprietor's name in the Terms. **This is the blocker.** | `legalIdentity.operatorLegalName` |
| L2 | Business address and support phone, **only if Paddle asks during verification.** Not published otherwise, and `legalIdentity.businessAddress` stays null | `legalIdentity.businessAddress` |
| L3 | Governing law and courts. **Drafted as Egypt** from the confirmed country; the section now exists and needs the owner's approval rather than an answer | Terms "Governing law" |
| L4 | Liability limit, warranty disclaimer and indemnity wording | Terms (sections not drafted) |
| ~~L5~~ | ~~Refund window and cancellation mechanics~~ — **answered: 14 days from the charge; cancellation at the end of the paid period.** The refunds policy now also lists the only grounds on which a refund is refused, and says no other ground will be used | Done |
| ~~L6~~ | ~~Payment provider and merchant of record~~ — **answered: Polar** (changed from Paddle on 2026-12-14, ADR-106). Its buyer terms (polar.sh/legal/checkout-buyer-terms) are referenced rather than reproduced; refund requests can also go to support@polar.sh | Done |
| ~~L7~~ | ~~Hosting and infrastructure providers~~ — **answered: Railway, Resend, Polar,** now named in the privacy policy. Regions are still not stated, and no residency promise is made | Mostly done |
| **L8** | **How long a backup copy may hold deleted content.** The rest of deletion is settled; this one needs an ops answer, and it cannot be answered until there is a scheduled backup at all (`deploy-railway.md` §3: there is none). No figure is published meanwhile | `dataDeletion.backupRetentionDays` |
| ~~L9~~ | ~~Businesses only, or consumers too~~ — **answered: business and professional only.** Stated in the Terms under "Accounts and workspaces" and in the refunds policy | Done |
| L10 | Data processing agreement, SLA: publish or not | Legal index (not linked today) |

## Already stated in the drafts (check they match how the service is run)

- The website sets no cookies and loads no analytics. The Studio sets strictly necessary session and CSRF cookies (`packages/auth`, prefix `wakeel`).
- Trace spans are deleted after 30 days by default (ADR-049).
- Model calls go to the provider the customer configures, with the customer's own key.
- Prices in USD; monthly charged monthly, annual charged once a year in advance.
- Polar is named as merchant of record, and the terms say Wakeelk never receives or stores card details. Both are true of every checkout: the api opens Polar's hosted checkout and never sees a card (ADR-106).
- The acceptable use policy now says in terms that Wakeelk has no bulk, scheduled or outbound messaging feature, and that building one on top of the Bridge API breaches the policy. That matches the code: open question 9 restricts turns to reactive ones plus the inactivity trigger.

## Not drafted, and deliberately so

L4 (liability limit, warranty disclaimer, indemnity) has no section. These are the clauses where wording copied from elsewhere does the most harm and where a non-lawyer guessing does real damage. The reviewer should draft them. Their absence does not block Paddle's domain review, which asks for Terms, a Refund Policy and a Privacy Policy to exist and be reachable.
