# Review: p34-1 PR 2, every path parameter parsed (ADR-103 §4)

No screen changes. This PR changes how the api reads path parameters, and what the router answers when it refuses a URL itself.

## API path parameters
- Scope: `apps/api/src/params.ts`, `apps/api/src/app.ts`, and the routes in `apps/api/src/routes/{agencies,agents,auth,bots,config-vars,connections,conversation-history,emulator,models,table-rows,tables,traces}.ts` and `routes/bridge/{index,operations,webhook-tools}.ts`.
- What was changed:
  - The 20 `request.params as …` casts are gone:
    - Studio routes read ids through `pathParams(schema, request)`. An id that does not parse is `not_found`, the same answer as a well-formed id that does not exist.
    - Bridge and emulator caller ids use the new `bridgePathParam(request, name, schema)`, which keeps their published `validation_failed` answer.
  - The 35 `Schema.parse(request.params)` / `parse(req.params)` calls and the 5 hand-written `safeParse` + `not_found` blocks now use `pathParams` too. The 11 in `evals.ts` and `knowledge.ts` were found in a second pass; the hygiene test now also fails on a hand-parsed `params`. The only remaining `.parse(request.params)` is `config-vars`' `:env/:key`. Those are names the builder chooses, so a bad one stays a 400 field error, as `config-vars.test.ts` documents. The bot id in the same path is `not_found`.
  - The schemas got stricter. `BotId`, `WorkflowId`, `ConnectionId`, `ApiKeyId`, `AgencyId`, `AgencyMemberId`, `WorkspaceId` and `TurnId` replace `z.string()` and `z.string().max(40)`. The OAuth `:provider` is `z.enum(SOCIAL_PROVIDERS)`, and the model-key `:provider` is `ModelProvider`.
  - `replay()` takes a parsed event id. Both callers, the Bridge and the Studio, parse it with the shared `ReplayParams`.
  - The router (`routerOptions.maxParamLength = 256`, `frameworkErrors`):
    - It accepted only 100-character segments. That refused Bridge caller ids of 101–255 characters, which `bridge-api.openapi.yaml` publishes as valid. It did so with Fastify's own 414 body, which was not a problem document and echoed the whole path.
    - Now ids up to 256 characters reach the route.
    - A longer segment is a `not_found` problem document, and broken percent-encoding is a `validation_failed` one. Neither echoes the path.
- Dead code removed:
  - `paramsWith`, which forged a request to re-read a connection just created;
  - `IdParam`;
  - `EventIdParam` and `replay`'s second parse;
  - four copies of `safeParse` → `throw not_found`;
  - `isSocialProvider` checks in the two OAuth routes, now covered by the schema.
- Shared code/components improved: one helper per answer (`pathParams`, `bridgePathParam`). `route-hygiene.test.ts` fails the build if any source file casts `.params as` or parses `params` by hand again (one documented exception).
- Functional fixes:
  - Bridge and emulator conversations and users with 101–255-character external ids work. A new test sends a 255-character id.
  - Every router refusal is a problem document carrying `X-Request-Id`.
- Behaviour changes, all on Studio routes, all to the documented ADR-103 §4 answer. A malformed id on these routes was 400 `validation_failed` and is now 404 `not_found`:
  - agent (`:botId`, `:turnId`);
  - draft docs;
  - agencies;
  - evals and knowledge bases;
  - model keys (`:provider`);
  - emulator `:botId` and replay paths.
  
  Bridge answers are unchanged: the contract tests in `bridge.test.ts` and `bridge-operations.test.ts` pass untouched.
- Security checks:
  - A malformed, over-long or injection-shaped id never reaches a query. `path-params.test.ts` covers this with 11 Studio cases, including `conn_%27%3B--` and 500-character ids.
  - The router no longer reflects the request path into its error body; a test asserts this.
  - Tenant isolation is unchanged. `withWorkspace` still scopes every read, and the two-tenant tests pass unmodified.
- Performance checks: a parse of a short string per request. No new queries; one fewer, since `paramsWith` re-read is gone (the create path passes the id).
- Notes: the full api suite runs 452 tests (447 passed, 4 skipped email-sandbox e2e). The one test that pinned an old answer, `config-vars`' 400 for a bad key, was kept by design rather than changed.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Every failure is a problem document with a request id, including the router's own refusals. A real Bridge contract bug, ids of 101–255 characters, is fixed and tested. |
| Best Practices | 9 | Tests first: `path-params.test.ts` failed 4 of 5 on the old code, with 414 non-problem bodies and wrong codes. zod at every path boundary. |
| Performance | 9 | No added queries and one removed. Parsing is constant-time on ≤ 256 characters. |
| Security | 9 | No raw id reaches SQL. The path is no longer reflected in errors. The static guard stops casts from returning. |
| DRY | 9 | Two helpers replace 20 casts, 35 inline parses and 5 hand-written not-found blocks. `ReplayParams` is shared by the Bridge and the Studio. |
| Clean Code | 9 | `paramsWith`, `IdParam`, `EventIdParam` and the double parse are removed. The one intentional `parse(request.params)` has a comment saying why. |
| Shareable / Shared | 9 | `pathParams` and `bridgePathParam` live in `params.ts` with the shared param schemas, and the hygiene test is the place for the next rule (PR 3). |

Verdict: PASS.
