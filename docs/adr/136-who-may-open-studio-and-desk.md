# ADR-136: Who may open Studio and who may open Desk

**Status:** proposed. Eyad asked for it on 2026-12-25 ("sort out the permissions: who looks at Studio and who looks at the other one"). The rules below are the proposal, and the PR waits for his review because it changes authorisation.
**Changes:** ADR-135 §1 ("this is navigation, not access control"). Adds a field to `WorkspaceSummary`, `MemberResponse`, `InvitationResponse`, `UpdateMemberRequest` and `CreateInvitationRequest`.
**Builds on:** `docs/security/rbac.md`, ADR-113 §6 (the `agent` role), ADR-135

## Context

ADR-135 split the workspace into two sides, but every role still reads both. A person hired to answer customers can open every agent and read its instructions. A freelancer hired to build an agent can read every customer's messages and deals.

Roles do not answer this. A role says how much someone may do; the side says where. A sales manager is an admin of Desk and nothing in Studio.

## Options

1. **More roles** (`desk_admin`, `studio_viewer` and so on). Five roles become twelve, and each new one touches every place that lists roles. Rejected.
2. **A permission editor per member.** Forty switches per person. It answers questions nobody has asked, and it makes mistakes easy. Rejected for now; `holds` is the one place it would go.
3. **One more choice per member, which narrows the role.** Chosen.

## Decision

1. **The choice.** Each member has an `access`: both sides, Studio only or Desk only. The team page shows it next to the role, and an invitation carries it. Inviting an `agent` starts at Desk only; every other role starts at both.
2. **What it does.** It takes the other side's permissions away from the role. It never adds one. Every permission is on one side or shared, and a test fails when a new one is on neither list. `docs/security/rbac.md` has the table.
3. **Where it is enforced.** In `requireMember`, the guard every people's route goes through, so a hidden page's requests answer `forbidden`. The Studio hides the switch, and an address on the closed side opens the side the member may use. That is a courtesy; the API is what refuses.
4. **Who changes it.** Whoever may change roles. Nobody changes their own. An owner always has both, checked again by the database. Only an owner may give a side they cannot open themselves, and only owners have both by right, so an admin of Desk cannot make an admin of Studio.
5. **Existing members and invitations** keep both sides.
6. **Channels.** Connecting a channel belongs to Desk but needs an agent to answer on it, so the list of agents (names and ids, no instructions) also opens for `inbox.manage_channels`.
7. **Links between the sides** (ADR-135 §5) are left out of an answer when the reader may not open the other side.

## Consequences

- Team, Settings, API keys, secrets and the audit log belong to neither side, so an admin of one side still sees them. The audit log names agents and channels, never what a customer wrote. To keep those away too, give a lower role.
- An API key carries at most what its creator holds. Narrowing someone does not change keys they already made, as with a role change today.
- An agency gives its members both sides of a client's workspace, and the workspace's owner can narrow them there. Changing that member's role from the agency later leaves the access alone.
- A tool an agent runs is not a member and is unaffected.
