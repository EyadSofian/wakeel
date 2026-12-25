# Design review: who may open Studio and Desk (p56-2, ADR-136)

Screen: settings-members, six states, light and dark, 1280 and 1440. Opened and looked at: default (light en 1440), rtl (dark ar 1280, both passes) and the invitation dialog (light en 1440). Not every file was opened.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | Teal only on the open tab, "Invite member" and the focus ring |
| 2 | Gradient, glow, decoration | pass | None added |
| 3 | Status colours | pass | Access is a choice, not a status, so it has no colour |
| 4 | Dark hierarchy | pass | Name, then address, then controls |
| 5 | Weights and sizes | pass | Existing table and field styles |
| 6 | Sentence case | pass | "Can open", "Studio only", "Desk only" |
| 7 | Clipped or overlapping | **fail** | At 1280 the sixth column pushed "Joined" half out of view and hid "Remove" |
| 8 | Radii | pass | Unchanged |
| 9 | Shadows | pass | Only the dialog floats |
| 10 | Spacing | pass | The new select is as wide as the role's |
| 11 | Card grid | pass | Not used |
| 12 | Icons | pass | None added |
| 13 | Selected and primary | pass | One primary button per surface |
| 14 | Empty or cramped | pass | An owner's row says "Studio and Desk" as text, since it cannot change |
| 15 | RTL | **fail** | A long address lost its beginning instead of its end |
| 16 | Names and errors | pass | The select's name is "What Ahmed Hassan can open"; a refusal shows the API's reason above the table |
| 17 | States | pass | Loading rows match the new column count |
| 18 | Focus ring | pass | Shared select |
| 19 | Least considered element | **fail** | The role's help text named three roles of five; "Agent" had none |

Fixes: the address sits under the name, so the table is five columns again; the address is cut at its end in both directions; the help text covers agents.

## Pass 2

Rows 7, 15 and 19 pass: at 1280 in Arabic every column and "Remove" are in view. The rest is unchanged.

## Behaviour checked

- Browser, 5 new flows: one-sided members get no switch, and typed addresses on the closed side open their own side; changing access sends only that field; an owner's access and your own cannot be chosen; inviting staff starts at Desk only.
- API, 8 tests on a real database: every side's routes answer or refuse; the change works on the next request and is in the audit log; an admin of one side cannot widen themselves, others, or an API key; a second workspace learns nothing.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Enforced on the server, audited, and existing members keep what they had |
| Best Practices | 9 | One guard, one rule, one place to add a permission |
| Performance | 9 | No new request; the membership row was already read |
| Security | 9 | Tests cover widening by self, by invitation, by key and across workspaces. Keys made before a member is narrowed keep their scopes, as with roles |
| DRY | 9 | `holds` replaces role checks in five route files |
| Clean Code | 9 | A new permission on neither side fails a test |
