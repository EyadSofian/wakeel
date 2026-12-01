# Legal review notes (internal)

The policy drafts in `apps/marketing/src/content/legal.ts` are original text and describe only what the repository shows. They are not legal advice and are not in effect. A production build of the site refuses to run until the owner sets the fields in `ownerDecisions` (`apps/marketing/src/content/commercial.ts`).

## Needed from the owner before review

| # | Question | Where it lands |
|---|---|---|
| L1 | The operator's full legal name, as it must appear in the terms (Paddle prefers the legal name for a sole proprietor) | Terms "Who we are", Privacy "Who is responsible" |
| L2 | Business address and support phone, if the chosen payment provider requires them | Terms, contact page |
| L3 | Governing law and courts; jurisdiction of the operator | Terms (section not drafted) |
| L4 | Liability limit, warranty disclaimer and indemnity wording | Terms (sections not drafted) |
| L5 | Refund window and exceptions, and how cancellation takes effect (end of period or immediate) | Refunds policy |
| L6 | Payment provider and merchant of record (Paddle, Creem or other); its buyer terms and refund rules | Terms "Fees and billing", Refunds |
| L7 | Hosting and infrastructure providers and their regions (production currently runs on Railway; confirm before naming) | Privacy "Model providers and other services"; subprocessor list |
| L8 | Retention of conversations, knowledge bases and logs after a workspace ends; deletion timeline | Privacy "How long we keep it" |
| L9 | Whether customers are businesses only, or consumers too (changes mandatory refund rights) | Terms "Accounts", Refunds |
| L10 | Data processing agreement, SLA: publish or not | Legal index (not linked today) |

## Already stated in the drafts (check they match how the service is run)

- The website sets no cookies and loads no analytics. The Studio sets strictly necessary session and CSRF cookies (`packages/auth`, prefix `wakeel`).
- Trace spans are deleted after 30 days by default (ADR-049).
- Model calls go to the provider the customer configures, with the customer's own key.
- Prices in USD; monthly charged monthly, annual charged once a year in advance.
- No online checkout is active.
