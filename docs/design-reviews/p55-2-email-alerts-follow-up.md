# Design review: e-mail cards, team alerts and quiet-customer follow-up (ADR-130)

Screens: `integrations` (all states, plus the new `email` and `email-rtl` dialog), `agent-build-email`, `agent-build-alerts` and `agent-build-follow-up` (default and rtl). Light and dark, 1440 and 1280.
Tool: `integrations-shots.spec.ts` and `agents-shots.spec.ts`. I opened a sample of the new shots covering every new screen, both languages, both themes and both sizes; the rest were compared by the runner, not opened one by one.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Turquoise only on the primary button, switches and the selected node. |
| 2 | Gradient, glow, blur | pass | None added. |
| 3 | Status colours only with a status | pass | The mail mark is neutral grey (`--brand-mark-email`), not a status colour. |
| 4 | Dark hierarchy | pass | Section titles read before help text in `agent-build-follow-up` rtl-dark-1280. |
| 5 | Weights, sizes, caps | pass | Existing field, section and dialog components. |
| 6 | Sentence case | pass | "When the customer goes quiet", "Send from". |
| 7 | Truncation, overlap | **fail** | In Arabic the port number sat under the select's arrow. In English at 1280 "The address on the customer's account" was cut. |
| 8 | Radii | pass | Component radii. |
| 9 | Shadow on non-floating | pass | Only the dialog floats. |
| 10 | 4 px grid | pass | The dialog's existing grid; two columns line up. |
| 11 | Card grids where a list fits | pass | E-mail joins the existing app list. |
| 12 | Icon set | pass | Line icons: envelope, bell, hourglass. |
| 13 | Primary action in one second | pass | One "Connect" button in the dialog; one switch opens each team setting. |
| 14 | Meaningless space or cramped | pass | A setting's fields show only when its switch is on. |
| 15 | RTL | **fail** | Same port field. Addresses and the server name stay left to right, as they should. |
| 16 | Names match §3 | pass | "E-mail" / «البريد الإلكتروني» in the list, dialog and card. |
| 17 | Empty, loading, error, long | pass | `integrations` empty, loading and error re-shot. A rejected sign-in uses the dialog's existing error (`rejected`). |
| 18 | Focus ring | pass | Visible on the dialog's first field in all `email` shots. |
| 19 | What looks unconsidered | **fail** | Under "The customer's account" the help warned about addresses typed in chat, which only concerns the other choice. The footer said the action "changes data in E-mail". |

Fixes: the port select follows the page direction; the option reads "The customer's account e-mail"; the help shows only for a typed address; the footer says the customer confirms each e-mail and test chats send nothing.

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1–6, 8–14, 16–18 | | pass | Unchanged. |
| 7 | | pass | The option fits in `agent-build-email` default-light-1280. |
| 15 | | pass | Number right, arrow left in `email-rtl` light-1280. |
| 19 | | pass | The new footer shows in `agent-build-email`. |

Baselines: the `integrations` baselines also pick up the current sidebar, which had changed on main without them. `agent-build-connector` baselines are out of date on main for the same reason and are not touched here. No motion was added.

## E-mail cards, team alerts and follow-up
- Scope: the `email` connection, `send_document` and `send_invite` cards, `alerts` and `followUp` on the agent.
- Dead code removed: the "coming soon" calendar card, which the invitation card replaces.
- Shared code improved: connector write claims, the Integrations dialog and the connector inspector serve e-mail too. The egress address policy is one function for HTTP and mail.
- Functional fixes: `send_document` first described its input with list bounds the agent schema refuses, so the card could not be saved. The bounds moved to `EmailDocumentInput`.
- Security checks: mail leaves only through `apps/egress`; capability tokens are refused there; TLS before the password; private addresses refused; two-tenant test on `agent_emails`; the password is never returned.
- Performance checks: `pnpm bundle:budget` passes, 27 bytes under the Studio first-load limit. The next feature that adds first-load code will need to make room.
- Notes: no message has been sent through a real mail provider yet.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Limits, one send per action, failures with a code and a fix, test chats send nothing. |
| Best Practices | 9 | zod at each boundary, ADR first, tests for each path. |
| Performance | 9 | Alerts run in the maintenance queue, not in the reply. Bundle within budget. |
| Security | 9 | The checks above; the SSRF and capability suites pass unchanged. |
| DRY | 9 | No second connector, dialog or card system. |
| Clean Code | 9 | Lint and types clean; one module per concern. |
| Shareable / Shared | 9 | Both cards and settings work for any agent, with nothing specific to one customer. |

Verdict: PASS for the code. Before relying on it live, connect one real mailbox and send one of each message.
