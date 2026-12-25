# Review: p34-1 PR 4, Back Office flows and request paths

## Back Office destructive actions
- Scope: `apps/back-office/tests/{flow-api,flows.spec,mock-api}.ts`, `apps/back-office/src/api/{queries,paths.test}.ts`, `apps/back-office/src/screens/Admins.tsx`, `packages/web/src/api.ts` (`apiPath`), `packages/web/test/api.test.ts`, package scripts.
- What was changed:
  - **Browser flows.** `pnpm back-office:flows` runs 11 Playwright flows against a stateful mock of the api's rules (`flow-api.ts`). The mock covers:
    - step-up once per session;
    - five wrong codes, then `rate_limited`;
    - the role ceiling;
    - revisions checked through `If-Match`.
    
    The flows cover:
    - step-up: refused → dialog → code → the action repeats once and succeeds, and the next action does not ask; a wrong code; the limit after five wrong codes; cancelling; a digits-only field;
    - granting a role above the operator's own (refused inside the dialog) and then a role within it;
    - revoking, with the operator's own grant disabled;
    - suspend, resume and cancel a subscription, with the revision sent each time and the short-reason guard;
    - publish (no code, revision sent) and retire (code) a plan;
    - an id from the address bar sent as one encoded segment.
  - **Encoded paths.** Every id the Back Office puts in a request path goes through `apiPath` (17 call sites), a tagged template in the shared web kit that encodes each value as one segment. `src/api/paths.test.ts` fails if a raw interpolation returns.
  - **Admins.** A refused grant or revoke now shows inside the dialog the operator is looking at. It used to render on the page behind the modal, where nobody could see it. The error clears when the dialog closes, matching UserDetail and the subscription dialogs.
- Dead code removed: the page-level `failure` banner on Admins, which was hidden behind the modal.
- Shared code/components improved:
  - `apiPath` lives in `@wakeel/web/api` next to `ifMatch`, so the Studio can adopt it. It is not adopted there in this PR (see Notes).
  - The flows reuse the shots' fixtures (`mock-api.ts` exports them) instead of a second copy.
- Functional fixes:
  - The Admins refusal is visible. `the role above …` was run against the old `Admins.tsx` and failed: element not found.
  - Ids such as `a/b?c` can no longer change which api route is called.
- Security checks:
  - The flows show the client never decides access: every refusal comes from the mock's server-side rules and is only rendered.
  - Encoding closes path traversal from the address bar. A test sends `usr_x/../admins?all` and checks the api saw `usr_x%2F..%2Fadmins%3Fall`.
  - Unchanged and still passing: the api integration suites that enforce these rules for real (`admin-step-up.test.ts`, including the 429 after five wrong codes; `admin-hardening.test.ts` for the ceiling; `admin-users`, `subscriptions` and `plans`). I found no api gap for these flows, so no api test was added.
- Performance checks: `apiPath` is a string reduce, and the Admins change only moves an element. The shots' bundle report is unchanged: `pnpm check`'s bundle budget passes.
- Notes:
  - Playwright does not run in CI today (`ci.yml` has no browser job; the Studio's e2e is the same). The flows run locally through `pnpm back-office:flows` and passed 33/33 with `--repeat-each=3`.
  - Adding a browser job to CI is a follow-up.
  - The Studio's own api calls are not converted to `apiPath` here. This slice is the Back Office, and the Studio is another session's area.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every destructive action has a browser flow for success, refusal and its guard rails. The one real UX defect found (a hidden refusal) is fixed and guarded by a test that fails on the old code. |
| Best Practices | 9 | Flows wait on recorded requests (`expect.poll`), not timers. They assert both what is shown and what is sent (the `If-Match` revision, encoded paths, bodies). They passed 3× with no flake. |
| Performance | 9 | No runtime cost beyond string encoding; the bundle budget passes. |
| Security | 9 | Path segments are encoded and a test guards it. The flows confirm the UI defers to server refusals (step-up, ceiling, rate limit). |
| DRY | 9 | One `apiPath` in the shared kit. The flows reuse the shots' fixtures. Admins errors now use the same in-dialog pattern as the other screens. |
| Clean Code | 9 | `flow-api.ts` documents each rule it mirrors. The dead page-level banner is gone. Scripts are split into `shots` and `flows`. |
| Shareable / Shared | 9 | `apiPath` is in `@wakeel/web/api` for both apps. `flowApi(page)` can host future flows without changes to `mock-api.ts`. |

Verdict: PASS, with the CI gap stated above. It is not hidden; it is a follow-up for whoever owns CI.
