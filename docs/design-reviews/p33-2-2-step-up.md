# Design review: p33-2 PR 2, step-up before destructive actions (ADR-103 §5)

Screens:
- `step-up`: the code dialog over a suspension the api refused for a missing code.
- `step-up-wrong`: the same dialog after a wrong code.

States shot:
- Both screens in default and RTL, in light and dark, at 1440 and 1280.
- The dialog has no list, so it has no empty state.
- The api answers at once, so there is no loading state. While it waits, the confirm button is disabled (`confirm.isPending`).
- Its error state is `step-up-wrong`.

Every other Back Office screen was re-shot against its baseline to check the provider in the shell changed nothing; the result is in the PR description.

## First pass: what was wrong

| # | Found | Fix |
|---|---|---|
| 1 | The code field inherited `dir="rtl"` in Arabic, so `123456` would be typed from the right and read as a reversed number. | `dir="ltr"`: a code is digits in a fixed order in every language. |
| 2 | The first draft used `tracking-widest` to space the digits. That is a typographic value outside the shared scale. | Removed. `tabular-nums` keeps the digits even, from the shared type utilities. |
| 3 | Typing letters, spaces or a pasted "123 456" left the confirm button dead with no reason given. | The field keeps digits only and stops at six, so a paste from an authenticator that groups the code still works. |

## Second pass: checklist

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Accent only for primary, active, links, focus | Pass | `step-up/default-light-1440`: the focused field's ring is the only accent. Confirm becomes the filled primary once six digits are in. |
| 2 | No decorative effects | Pass | The shared Dialog and its scrim, nothing added. |
| 3 | Status colours only for status | Pass | The wrong-code card is the shared ErrorState. |
| 4 | Dark keeps the hierarchy | Pass | `step-up-wrong/rtl-dark-1280`: the title, the error card, the field and the footer read in that order. |
| 5 | Type scale | Pass | Title, body, label and help come from Dialog and Field. |
| 6 | Sentence case | Pass | "Confirm it is you", "Six-digit code", "Confirm". |
| 7 | Nothing clipped | Pass | The Arabic body wraps to two lines inside the dialog at 1280. |
| 8 | Radii | Pass | Shared Dialog, Field and Card. |
| 9 | Shadows | Pass | The dialog only, which floats. |
| 10 | Spacing | Pass | Dialog's own `gap-6` between the error card and the field. |
| 11 | Tables over card grids | Pass (n/a) | A single-field dialog. |
| 12 | Icons | Pass | None needed. |
| 13 | Primary action clear | Pass | One primary (Confirm), disabled until the code is complete; Cancel is secondary. Enter submits the form. |
| 14 | Space | Pass | One field, its help, and the error only when there is one. |
| 15 | RTL | Pass | `step-up/rtl-*`: buttons on the end side, Confirm last. The code stays left to right (fix #1). |
| 16 | Copy | Pass | Says what is needed (a fresh code from the authenticator) and what it buys (no further prompt for five minutes in this session). The wrong-code title and fix are the api's own. |
| 17 | States | Pass | Disabled while incomplete or sending. The wrong-code state is shot. A cancel shows the original refusal ("Confirm it is you" with its fix) in the screen's own error area. |
| 18 | Focus ring | Pass | `step-up/default-light-1440`: the field is focused on open. |
| 19 | Unconsidered element | Pass (second pass) | First pass: #1–#3. Considered and kept: the suspension dialog stays visible under a second scrim, so the person can see which action the code confirms. The api's problem text is English in Arabic, as in every Back Office error; translating problem documents is outside this task. |

## Step-up (API and Back Office)
- Scope:
  - `POST /v1/admin/step-up`, and `requireStepUp` on 8 routes;
  - `AuthService.confirmStepUp` / `steppedUpAt` (Redis, keyed by a hash of the session id);
  - the new error code;
  - in the Back Office: `StepUpProvider`, `useStepUpGate`, and `withStepUp` around every mutation hook.
- What was changed:
  - These actions refuse with `admin_step_up_required` (403) unless this session entered a TOTP code in the last 5 minutes:
    - suspend or restore a person;
    - suspend or cancel a subscription;
    - revoke a grant;
    - grant, change or revoke an administrator;
    - retire a plan.
  - The check runs before anything is read or changed.
  - The Back Office turns that refusal into the code dialog and repeats the action once.
- Dead code removed: the TOTP helpers copied inside `mfa.test.ts` now live in `test/totp.ts`. `stack.ts` builds every browser through one `asBrowser`.
- Shared code/components improved:
  - One provider and one gate cover all five mutation hook families, with no per-screen code.
  - `adminWith` enrols two-factor through the real routes, so every admin suite exercises real TOTP.
- Functional fixes: none beyond the feature.
- Security checks:
  - `test/admin-step-up.test.ts` (9 tests, red before the code) covers:
    - every listed action refuses without a code and changes nothing;
    - a code opens them and is audited (`admin.step_up`);
    - reads and sign-out do not ask;
    - the step-up lasts exactly five minutes on the api clock;
    - another session of the same person is not stepped up;
    - a wrong code is `two_factor_failed`, and after five, even a right code is `rate_limited`;
    - a malformed code is a 400;
    - a customer gets `admin_forbidden`.
  - The code is never logged or stored. Redis holds a hash of the session id and a time.
  - better-auth's `verifyTOTP` was read in the installed 1.7.23 to confirm it leaves a live session unrotated and does not limit attempts; that is why our limiter exists.
- Performance checks:
  - One Redis GET on each destructive request. The dialog and gate are 4.8 KB of source in the shell chunk, with no new dependency.
  - The gate adds no request unless the api refuses.
- Notes:
  - TOTP only, a 5-minute window and the list of actions are ADR-103 §5, proposed. They are Eyad's call.

## Scores

| Gate | Score | Evidence |
|---|---|---|
| Enterprise Quality | 9 | A proportionate policy (destructive and authority-changing actions only), a defined window, limited attempts, an audited step-up, and a dialog with every state shot. |
| Best Practices | 9 | Server-enforced. The client only translates a refusal into a question. Context, not a module singleton. Pure retry logic unit-tested. |
| Performance | 9 | One Redis read per destructive request. No new dependency. |
| Security | 9 | Fresh proof bound to the session, brute force capped, tested end to end with real TOTP. |
| DRY | 9 | One gate for every mutation. TOTP test helpers shared, not copied. |
| Clean Code | 9 | `requireStepUp` is one line per route. `withStepUp` is 8 lines with its reason. |
| Shareable | 9 | `StepUpProvider` and `useStepUpGate` would serve a Studio step-up unchanged, given the same endpoint. |
