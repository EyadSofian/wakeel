# Design review — p19-5 verification UX

Screens shot: `sign-in-provider-error` (new), light and dark, 1440 / 1280 / 390, `default` and `rtl`.
Command: `pnpm studio:shots --screen sign-in-provider-error`.
Files: `apps/studio/.shots/sign-in-provider-error/`.

## What is new on screen

1. A banner on `/sign-in` for a social sign-in that failed, read from better-auth's `?error=` and
   translated. The shot uses the exact code seen in production: `?error=account+not+linked`.
2. `Back to sign in` on the verification screen, from the shared `BackToSignIn` component, which
   also replaces three hand-rolled copies on Take a Demo, forgot password and reset password.
3. A success banner and a standing "this page updates by itself" line on the verification screen.

## Harness gap found and fixed before reviewing

`/v1/auth/providers` was never mocked, so `useProviders` came back empty and the Studio hid the
whole social block. **The Google button had therefore never appeared in any auth screenshot and
had never been reviewed**, on any of the four auth screens. The first pass of this review was shot
without it and is void; the mock now answers `{ providers: ["google"] }`, as production does, and
every auth screen gains the button in its shots from here on.

## Pass 1 (Google button present, banner `tone="error"`)

Fail on question 13. Everything else passed. Evidence below, then the fix, then pass 2.

**13. Can you tell in one second what is selected and what the primary action is? — FAIL.**
In `default-light-1440.png` and `default-dark-1440.png` the red banner is the heaviest element on
the screen, heavier than the orange `Sign in` button it sits above. The message is not a fault:
there is a password account on that address which has not been confirmed, and confirming it is all
that stands between the person and a working Google sign-in. Red overstates it and competes with
the one action the screen exists for.

**Fix applied.** `ProviderProblem` carries its own `tone`. `account_not_linked`, `access_denied`
and `signup_disabled` are `warning` — nothing broke, the person has something to do.
`state_mismatch`, `state_not_found`, `please_restart_the_process` and anything unrecognised stay
`error`. Pinned by a table-driven test so the decision cannot drift silently.

## Pass 2 (after the tone fix)

Re-shot and looked at again: `default-light-1440`, `default-dark-1440`, `rtl-light-1440`,
`rtl-light-390`. Every answer below was checked against those files, not predicted from the diff.

### Colour

1. **Accent only where allowed — PASS.** Orange appears on the `Sign in` button and the rule under
   the subtitle; the links (`Forgot password?`, `Take a demo`) use `--accent-text`. The banner uses
   status colour, not accent.
2. **No decorative gradient, glow or blur beyond ADR-033 — PASS.** The backdrop artwork and the
   panel tint are the ambient backdrop ADR-033 permits; the banner is a flat tinted block with no
   shadow.
3. **Status colours only where there is a status — PASS.** The only status colour on the screen is
   the banner, which is a status.
4. **Dark has the same hierarchy, not an inversion — PASS.** In dark the banner is a muted deep
   amber block against the near-black panel and still reads as secondary to the orange button;
   in light it is a pale amber block doing the same job.

### Type

5. **Three weights, defined sizes, no all-caps — PASS.** Banner title is body/medium, the fix is
   body/regular secondary. No letter-spaced or upper-case label anywhere in the shots.
6. **Sentence case — PASS.** "This email already has a Wakeelk password", "Continue with Google",
   "Take a demo". Only `Wakeelk` and `Google` are capitalised, as proper nouns.
7. **Nothing truncated, clipped or overlapping — PASS.** At 390 the banner wraps its title to two
   lines and the fix to three, with the full form including `Take a demo` still in view.

### Shape and space

8. **Radii follow the hierarchy — PASS.** Banner and controls are the 8px control radius; the
   auth panel keeps its larger shell radius.
9. **No shadow on something that does not float — PASS.** The banner has none.
10. **Spacing on the 4px grid, similar things spaced alike — PASS.** The banner sits in the same
    column rhythm as the notice banner that was already there; the gap above the first field
    matches the gap the notice state uses.
11. **No grid of identical cards where a list would be denser — PASS.** Not applicable; one column.
12. **Icons from one set, same stroke and size, no emoji — PASS.** With `warning` the banner icon
    is the Lucide triangle-alert the Banner component maps to that tone, same stroke and size as
    the circle-alert it showed on pass 1. The Google mark is the vendor's own, which Google's
    brand terms require and which is the one sanctioned exception to the single-set rule.

### Density and hierarchy

13. **Primary action readable in one second — PASS (was the pass 1 fail).** With `warning` the
    banner reads as context and the orange `Sign in` button is again the loudest thing in the
    column.
14. **No meaningless empty space, nothing cramped — PASS.** At 1440 the column is comfortable; at
    390 nothing is close enough to mis-tap.

### Content

15. **RTL fixtures render correctly — PASS.** In `rtl-light-1440.png` and `rtl-dark-1440.png` the
    panel order mirrors, the banner icon moves to the right edge, the text is right-aligned, and
    `Google` stays left-to-right inside the Arabic sentence without breaking the line box. The
    Google button mirrors with its mark on the right. Line height matches the Latin shots.
16. **Names and labels match §3, errors say what happened and how to fix it — PASS.** Each problem
    has a title naming what happened and a fix naming the next step. No exclamation marks; a test
    asserts both.
17. **Empty, loading, error and long-content states designed — PASS for this screen.** The banner
    is itself the error state; the screen's `default`, `focus`, `error` and `rtl` states are all
    registered. See the gap below for what is **not** covered.
18. **Focus ring visible in the shot that has focus — N/A.** This screen's states are `default` and
    `rtl`; the focus ring is reviewed on the `sign-in` screen's `focus` state, unchanged here.

### Overall

19. **What would look unconsidered beside Linear or Figma?** On pass 1, the red banner, which is
    now fixed. On pass 2 the remaining candidate is that `Sign in` and `Continue with Google` sit
    directly on top of each other with no divider, so the two routes read as a stack of two
    buttons rather than two alternatives. Take a Demo does not have this problem — its
    `sign-up/error-light-1440.png` shows a proper `or` rule between the Google button and the
    form — so the two screens are inconsistent with each other, which is the sharper version of
    the complaint. `auth.signIn.social` ("Or continue with") is defined in both catalogues and
    referenced nowhere, so the string for it already exists. Logged rather than fixed: changing
    the sign-in column is outside this task, and the owner has reviewed that column twice.

## What mocking the providers call exposed

Two shot states were only ever green because the unmocked `/v1/auth/providers` call was failing
and `SocialProviders` was drawing its own error banner. Answering that call honestly took the
banner away and showed what was underneath.

- **`sign-up error`** had no error of its own: the state waited for any `role="alert"` and got the
  providers banner. It is now scripted like sign-in's — fill the form with an address that is
  already registered, submit, and shoot the `email_taken` the api really answers. `POST
  /v1/auth/sign-up` is mocked to return it.
- **`forgot-password error`** fails the same way, and **this one is not ours**: it fails
  identically on a clean checkout of `main` at `93fb0b59` with every change in this branch
  stashed (6 of 6 `error` shots, same `getByRole('alert')` timeout). It is left failing and
  reported rather than papered over. That screen does not render `SocialProviders` at all, so its
  error state has no source and needs one designing — out of scope here.

Also seen while updating baselines: `pnpm studio:shots --screen <id> --update` filters
`shots.spec.ts` through `selectedScreens()`, but the sibling spec files in the same Playwright
project (`agents-shots`, `knowledge`, `tables`, `content`) ignore `REVIEW_SCREEN`. So `--update`
rewrote 21 unrelated agent baselines against this machine's rendering. They were reverted and only
the `sign-*` baselines are committed. The filter should be applied in those files too; not done
here.

## Not covered by this review, and why

The **`VerifyFirst` screen** — the one that gained the live check, the success banner and the back
link — is **not** in the shot registry and was not shot. It only appears after a signed-in but
unconfirmed account gets `email_not_verified` from a workspace-create attempt, which the shot
harness has no mock state for: it needs a session with `emailVerified: false` *and* a failing
mutation. Adding that state is worth doing and is not in this task.

Its changes are a `Banner`, a `<p>` and the shared `BackToSignIn` in an existing `AuthLayout`, all
components already reviewed elsewhere, and its logic is covered by tests. But it has not been
looked at in a browser, and this file should not pretend otherwise.

## Baselines

The screen is new, so it had no baseline. Baselines are written by `pnpm studio:shots --update`
and committed with this file.
