# Workspace roles and permissions (task 1.3)

**Status: proposed in the 1.3 PR, for Eyad's review.** The docs named the four roles (architecture §2.3) but not what each may do. This page is the proposal. The source of truth is `PERMISSIONS` in `packages/auth/src/rbac.ts`, and a test fails if this table drifts from it.

## Roles

- **Owner**: everything, including other owners and deleting the workspace. A workspace always has at least one owner (`last_owner`).
- **Admin**: runs the workspace (members, API keys, secrets, settings, audit log, usage). Cannot make anyone an owner, change an owner or remove one.
- **Builder**: builds, tests and publishes bots and manages their connections. Sees the member list. Cannot manage people, keys or secrets.
- **Agent** (ADR-113): staff who work the inbox and contacts. Reads bots and conversations; replies, claims and writes contacts; cannot build bots or manage people, keys or channels.
- **Viewer**: reads bots, conversations and traces. Changes nothing.

## Matrix

| Permission | owner | admin | builder | agent | viewer |
|---|:-:|:-:|:-:|:-:|:-:|
| `workspace.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `workspace.update` | ✓ | ✓ |  |  |  |
| `workspace.delete` | ✓ |  |  |  |  |
| `member.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `member.invite` | ✓ | ✓ |  |  |  |
| `member.update_role` | ✓ | ✓ |  |  |  |
| `member.remove` | ✓ | ✓ |  |  |  |
| `api_key.read` | ✓ | ✓ |  |  |  |
| `api_key.create` | ✓ | ✓ |  |  |  |
| `api_key.revoke` | ✓ | ✓ |  |  |  |
| `secret.read` | ✓ | ✓ |  |  |  |
| `secret.write` | ✓ | ✓ |  |  |  |
| `audit.read` | ✓ | ✓ |  |  |  |
| `usage.read` | ✓ | ✓ |  |  |  |
| `billing.manage` | ✓ |  |  |  |  |
| `bot.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `bot.create` | ✓ | ✓ | ✓ |  |  |
| `bot.update` | ✓ | ✓ | ✓ |  |  |
| `bot.delete` | ✓ | ✓ | ✓ |  |  |
| `bot.publish` | ✓ | ✓ | ✓ |  |  |
| `connection.read` | ✓ | ✓ | ✓ |  |  |
| `connection.manage` | ✓ | ✓ | ✓ |  |  |
| `integration.read` | ✓ | ✓ | ✓ |  |  |
| `integration.manage` | ✓ | ✓ | ✓ |  |  |
| `conversation.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `eval.run` | ✓ | ✓ | ✓ |  |  |
| `inbox.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `inbox.reply` | ✓ | ✓ | ✓ | ✓ |  |
| `inbox.assign` | ✓ | ✓ |  |  |  |
| `inbox.manage_channels` | ✓ | ✓ |  |  |  |
| `contact.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `contact.write` | ✓ | ✓ | ✓ | ✓ |  |
| `crm.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `crm.write` | ✓ | ✓ | ✓ | ✓ |  |
| `crm.override` | ✓ | ✓ |  |  |  |
| `crm.configure` | ✓ | ✓ |  |  |  |
| `task.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `task.write` | ✓ | ✓ | ✓ | ✓ |  |
| `task.manage` | ✓ | ✓ |  |  |  |
| `ticket.read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `ticket.write` | ✓ | ✓ | ✓ | ✓ |  |

## Access to Studio and Desk (ADR-136)

Every member also has an access: both sides (the default), Studio only or Desk only. It takes away the other side's permissions and never adds any. Code: `holds` and `SIDE_AREAS`.

| Side | Permissions |
|---|---|
| Studio | `bot.*`, `connection.*`, `integration.*`, `conversation.*`, `eval.*`, `usage.*` |
| Desk | `inbox.*`, `contact.*`, `crm.*`, `task.*`, `ticket.*` |
| Neither, so the role decides alone | `workspace.*`, `member.*`, `api_key.*`, `secret.*`, `audit.*`, `billing.*` |

One exception: `GET /bots` (names and ids) also accepts `inbox.manage_channels`, because whoever connects a channel chooses the agent that answers on it.

## Rules that depend on the target

These are not in the matrix because they depend on who is being changed. Code: `checkRoleChange`, `checkAccessChange`, `checkRemoval` and `checkInvite`.

- Only an owner may make someone an owner, change an owner's role or remove an owner.
- An admin may only give out roles at or below admin.
- The last owner cannot be demoted or removed: `last_owner` (409).
- An invitation carries the same ceiling as a role change.
- Access is changed by whoever holds `member.update_role`. Nobody changes their own, an owner always has both sides, and nobody but an owner gives a side they cannot open.
- An API key carries at most what its creator holds, after their access is applied. Like a role change, narrowing a member later does not change keys they already made; revoke those.

## API key scopes (task 1.4)

A workspace API key has no role. Its scopes are permission names from the matrix, at most the ones its creator holds, and never these: `workspace.update`, `workspace.delete`, `member.*` except `member.read`, `api_key.*`, `secret.*`. A leaked key therefore cannot lock the owners out, mint more keys or read provider keys. Routes for members, invitations, keys and secrets accept people only.

## Open points for review

- Builders cannot read API keys. A builder who wants to call the API from CI needs an admin to create the key. The alternative is to give builders `api_key.read` and `api_key.create` for workspace keys.
- Builders publish to production. If publishing should need an admin, move `bot.publish` to owner and admin only.
- Bridge keys (per connection) come under `connection.manage` (Phase 4), not `api_key.*`.
