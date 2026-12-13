# Wakeelk quality gates: the final enterprise standard

Set by Eyad on 2026-12-13. Every Wakeelk page, module and flow must pass all seven metrics below, each with an **honest score of at least 9/10** and evidence, before it counts as complete. Design reviews (`docs/design-reviews/`) record the scores in the reporting format at the end of this file.

## The seven metrics

### 1. Enterprise Quality
**Goal:** the page or module feels production-grade, scalable and professional, fit for a real enterprise SaaS product.
- clear architecture
- edge cases handled robustly
- strong UX states: loading, empty, error, success
- consistent across screens
- no hacky behaviour, placeholder-quality implementation or demo-only feel, unless explicitly intended

**Ask:** Would it be acceptable in a real enterprise product? Is it stable under real use? Are the states clearly handled? Does it scale structurally?

### 2. Best Practices
**Goal:** sound modern engineering and product practice.
- correct use of the framework
- proper state management, form handling and data fetching
- accessible semantics and correct routing
- no bad shortcuts, fake or misleading states, or unnecessary hidden technical debt

**Ask:** Is the implementation idiomatic and maintainable? Does it improve the codebase's direction rather than degrade it? Are its patterns reusable and intentional?

### 3. Performance
**Goal:** efficient and responsive, reviewed with evidence.
- no unnecessary bundle growth, redundant queries or renders, or oversized client logic
- lazy-load where it helps
- dead code eliminated
- interactions stay responsive

**Must check:** bundle impact, unnecessary re-renders, the route-level loading strategy, heavy dependencies, image and asset use, component-level inefficiencies.

**Ask:** Is it fast enough for a professional SaaS? Did we measure rather than guess? Did we avoid adding waste?

### 4. Security
**Goal:** a first-class requirement, not a later cleanup.
- correct auth, guards and permission checks
- no trust in client-only assumptions
- input validation where relevant
- no accidental privilege escalation
- secure session handling
- safe redirects and origin handling
- no exposed secrets
- no weak or misleading security behaviour

**Must check:** the authentication flow, authorisation (roles and guards), backend enforcement, tenant isolation, protection of sensitive actions, and errors that leak nothing sensitive.

**Ask:** Can a user do only what they are allowed to? Does the backend enforce the rules? Are there any security regressions?

### 5. DRY
**Goal:** no unnecessary duplication of logic, structure or styling.
- shared components, utilities and patterns instead of one-offs
- no copy-pasted logic, duplicated UI structures or duplicated business rules

**Ask:** Did we reuse shared patterns where it makes sense? Is there less duplication? Is it easier to maintain now?

### 6. Clean Code
**Goal:** understandable, structured and maintainable.
- readable names, clean file organisation, sensible component boundaries
- clear abstractions with no clutter
- no dead branches or orphaned code
- no unused imports, files or helpers

**Must do:** remove unused code, dead styles and obsolete paths; simplify unclear logic; reduce noise.

**Ask:** Would another engineer understand it quickly? Is the intent obvious? Is the code cleaner than we found it?

### 7. Shareable components, shared code, shared design
**Goal:** the product grows through reusable, consistent building blocks.
- common UI primitives and shared tokens
- shared layout language, interaction patterns, data-display patterns and admin/dashboard patterns
- shared styling standards across Studio and Back Office (ADR-092)

**Ask:** Can this component or pattern be reused elsewhere? Are Studio and Back Office aligned? Are we building a system, not random pages?

## Mandatory workflow per page or module

1. **Audit:**
   - current behaviour;
   - UI, logic, security and performance problems;
   - duplication and dead code.
2. **Implement:**
   - fix the functionality;
   - improve the UX, design quality and architecture;
   - consolidate shared pieces;
   - remove dead and duplicated code.
3. **Measure and verify:**
   - run the relevant tests;
   - verify locally;
   - check flows by hand where needed;
   - assess all seven metrics honestly.
4. **Score honestly:** a score out of 10 per metric, each backed by evidence, not vague claims.
5. **Loop:** any metric below 9 means it is not complete. Improve it, re-test and re-score.

## Completion rule

A page or module is **done** only when all of these hold:
- its behaviour is correct;
- the visual quality is professional;
- security is verified;
- performance is reviewed and acceptable;
- the code is cleaner than before, with less duplication and better shared patterns;
- every one of the seven metrics is honestly at 9/10 or more.

Otherwise it is **not done**.

## Reporting format

```
## <Page / Module name>
- Scope:
- What was changed:
- Dead code removed:
- Shared code/components improved:
- Functional fixes:
- Security checks:
- Performance checks:
- Notes:

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | | |
| Best Practices | | |
| Performance | | |
| Security | | |
| DRY | | |
| Clean Code | | |
| Shareable / Shared | | |

Verdict: PASS / NOT PASS. If not a pass: what remains and what is fixed next.
```

## Global rules

- No fake completion, no fake scoring, and no "good enough" below 9/10.
- No deployment before local verification.
- Never lose a teammate's work. Sync with the latest main before every merge, and resolve conflicts safely.
- Prefer building the system over one-off page hacks.
- Keep the Wakeelk identity intact.

**Final goal:** enterprise-grade, secure, high-performance, polished, cleanly architected, reusable, consistent, production-ready.
