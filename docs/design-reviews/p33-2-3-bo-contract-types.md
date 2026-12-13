# Review: p33-2 PR 3, Back Office types from contracts and one query-key factory

No visible change: all 237 Back Office shots match their existing baselines. The only mock change is that its ids are now valid ADR-012 ids, because the screens parse every response with the same schemas the api sends from.

## Back Office data layer
- Scope: `apps/back-office/src/api/{queries,keys}.ts`, the screens that imported hand-written types, `tests/mock-api.ts`, and the injected clock in `listPlatformWorkspaces` (PR 1).
- What was changed:
  - About 140 lines of hand-written response types are gone: `AdminMe`, `Overview`, `PlatformUser`, `PlatformWorkspace`, `Trial`, `Entitlement`, `Grant`, `WorkspaceState`, `AdminGrantRow`, `AdminRole`, `AuditEntry`, `Page` and `OverviewActivity`. Types are now `z.infer` of the schemas in `packages/contracts/src/admin-api.ts`.
  - Every read is parsed with its schema through one `read(schema, path)` helper, so a drifted response fails in the query, loudly, and not as a blank cell.
  - Dates arrive as `Date`, so seven `new Date(x)` wrappers are removed from screens.
  - `keys.ts` replaces 27 string-literal query keys with a hierarchical factory. A module's `all` root invalidates its lists and details, which removed the separate `["user", id]` and `["users"]` pairs.
  - The session read is parsed too (`SessionView`).
- Dead code removed: the hand-written types and `Page<T>` (unused), 7 redundant `new Date()` calls, and the vestigial `vars` parameter on two `onSuccess` callbacks.
- Shared code/components improved: the API and the Back Office share one source of truth for response shapes. The same schemas were already used by the api's response parsing (PR 1), so an api change that breaks a screen now fails a test on both sides.
- Functional fixes: none visible. The trial `endsAt` and grant `expiresAt` columns are `Date | null` rather than string-or-null.
- Security checks: nothing new. Parsing means a field a response should not carry is dropped by the api and ignored by the client.
- Performance checks: one zod parse per response, on at most 100 rows. No new dependency (`zod` was already a Back Office dependency). `contracts` is imported from the root specifier here; the web-kit PR moves browser imports to `@wakeel/contracts/browser`, and `admin-api.ts` is browser-safe (it imports only zod and sibling schema files).
- Notes: `trialStatus` already uses the injected clock (PR 1).

## Scores

| Gate | Score | Evidence |
|---|---|---|
| Enterprise Quality | 9 | A drifted response is a loud, typed failure. Shots unchanged. |
| Best Practices | 9 | Types inferred from schemas, not copied; keys are a typed hierarchy. |
| Performance | 9 | One parse per response, no new dependency. |
| Security | 9 | No change to trust: the server still decides. Responses are allow-listed at both ends. |
| DRY | 9 | About 140 lines of duplicated types and 27 literal keys replaced by one source each. |
| Clean Code | 9 | Seven redundant date conversions and unused types removed. |
| Shareable | 9 | `read(schema, path)` and `keys` are the pattern for the next modules. |
