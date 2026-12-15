# Design review: p32-6 the Studio says when a workspace is suspended, lapsed or in grace (ADR-098 §4)

Screens:
- `agents-home-suspended` (an error banner under the home header);
- `agents-home-grace` (a warning banner);
- `agents-home`, which is unchanged: a workspace in good standing shows nothing.

Each was shot in default and RTL, light and dark, at 1440 and 1280. All 20 existing `agents-home` shots still match their baselines.

## First pass: what was wrong

| # | Found | Fix |
|---|---|---|
| 1 | The shot override fetched the real quota through the mock and hit the preview's proxy, so no banner was drawn. | The override answers a complete quota itself. |
| 2 | A lapsed workspace's message needed two dates (period end, and when agents stopped), and the grace message needed the stop date. | The quota answer carries `periodEnd` and `graceEndsAt` from the same rule the server enforces (`graceEndsAt` in contracts), so the date shown is the date the API uses. |

## Second pass: checklist

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | Pass | None added. |
| 2 | Decoration | Pass | The shared `Banner` only. |
| 3 | Status colour only for status | Pass | Error tone when agents have stopped (suspended, lapsed); warning tone in grace. |
| 4 | Dark hierarchy | Pass | `agents-home-grace/rtl-dark-1280`. |
| 5 | Type | Pass | The Banner's own sizes. |
| 6 | Sentence case | Pass | "This workspace is suspended". |
| 7 | Clipping | Pass | The full sentence with the email fits at 1280 on two lines. |
| 8 | Radii | Pass | The shared Banner. |
| 9 | Shadows | Pass | None. |
| 10 | Spacing | Pass | It sits in the page's own gap under the header, like ProblemBanner. |
| 11 | Card grids | Pass | Not applicable. |
| 12 | Icons | Pass | The Banner's status icon. |
| 13 | Clarity | Pass | One line says what happened; the second says what stops, when, and who to contact. |
| 14 | Space | Pass | Nothing is shown in good standing, so no permanent strip. |
| 15 | RTL | Pass | Arabic copy, localized dates ("1 ديسمبر 2026"), the email kept LTR inside the sentence. |
| 16 | Copy | Pass | The same facts as the API's `workspace_suspended` and `subscription_lapsed` problems: nothing deleted, and who to contact. |
| 17 | States | Pass | When the quota is still loading or errors, no banner; the plan cards keep their own loading and error states. |
| 18 | Focus | Pass | Not interactive. |
| 19 | Unconsidered | Pass (second pass) | None. |

## Quality gates

## Studio subscription notice
- Scope:
  - `QuotaStatus.standing` (contracts), filled by `quotaStatus` from `currentSubscriptionFacts`;
  - `SubscriptionNotice.tsx` and `standingNotice` in the Studio;
  - en/ar messages;
  - two shot screens.
- What was changed: the Studio home says when the workspace is suspended, lapsed, or in its grace weeks, with the dates and who to contact.
- Dead code removed: none.
- Shared code/components improved:
  - `graceEndsAt` is now one function in contracts, used by the phase rule and the quota answer.
  - `SUBSCRIPTION_PHASES` sits in a dependency-free module, so `plan-limits` and `subscriptions` don't import each other.
- Functional fixes: builders learn of a suspension before a test chat fails.
- Security checks: the standing is read inside the workspace's own transaction (`currentWorkspace`) on an endpoint that already requires membership. It reveals only the phase and dates, never the admin's reason.
- Performance checks: one extra indexed read on the quota endpoint. The home and plan cards share one quota query.
- Notes: the banner is on the workspace home. Build and Test already show the API's refusal when a message is sent.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every phase is covered by a unit test. The DB test checks the phases and dates against the server's rule. Shots cover both banners in both languages. |
| Best Practices | 9 | The data comes from the contract-parsed quota; copy is in the message catalogue. The quota field defaults, so older answers still parse. |
| Performance | 9 | One indexed read; no new request on the client. |
| Security | 9 | Membership-gated, own workspace only, no admin reason exposed. |
| DRY | 9 | One grace rule, one phase list, the shared Banner. |
| Clean Code | 9 | A pure rule and a small component, both documented. |
| Shareable / Shared | 9 | `@wakeel/ui` Banner; contracts types end to end. |

Verdict: PASS.
