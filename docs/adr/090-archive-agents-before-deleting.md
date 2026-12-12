# ADR-090: Archive an agent before it is deleted

**Status:** accepted — chosen by Eyad on 2026-12-12 ("أرشفة الأول") over immediate permanent deletion.

## Context

The Studio had no way to remove an agent. The api already had `DELETE /v1/workspaces/{ws}/bots/{botId}`,
which deletes the bot row at once. Every table that belongs to a bot references it with
`on delete cascade` (versions, drafts, conversations, turns, messages, knowledge bases and chunks,
tables, config variables, evals, agent drafts and runs), so that call silently removes all of the
agent's data with no way back. `bots.archived_at` has existed since migration 0004 and every list,
`getBot`, the quota count and usage metering already skip archived rows, but nothing ever set it.

We sell to large companies. One mistaken click by a builder must not erase a live agent's
conversation history and knowledge.

## Options

1. **Permanent delete behind a confirmation.** Fastest. A mistake cannot be undone.
2. **Archive, then purge after 30 days (chosen).** The agent stops answering and disappears from
   lists at once; it can be restored for 30 days; then the worker deletes it for good. An owner can
   still delete an archived agent permanently before the 30 days are up.
3. **Archive only, never purge.** Data and storage grow forever, and "delete my data" requests
   cannot be honoured.

## Decision

- `POST …/bots/{botId}/archive` sets `archived_at`. Permission `bot.delete`. Audited `bot.archived`.
  Archiving an already archived agent is `not_found`, like every other action on it.
- `POST …/bots/{botId}/restore` clears `archived_at`. Permission `bot.delete`. Audited `bot.unarchived` (`bot.restored` already means restoring a version).
  Restoring counts against the plan's agent limit (ADR-085) in the same transaction.
- `GET …/agents/archived` lists archived agents with `archivedAt` and `purgeAt`
  (`archivedAt + 30 days`).
- `DELETE …/bots/{botId}` now deletes **only an archived agent**. A live one answers
  `409 agent_not_archived` ("Archive the agent first"). Audited `bot.deleted`.
- The Bridge refuses traffic for an archived agent's connections with `409 agent_archived`, so a
  channel (Chatwoot, WhatsApp, a customer's server) gets a coded error instead of a silent drop.
  The Studio test chat already returns `not_found`, because `getBot` skips archived rows.
- The worker's hourly `agent-purge` job deletes agents archived more than 30 days ago, per
  workspace under `withWorkspace`, and writes a `bot.purged` audit entry for each.
- The Studio shows "Archive agent" in the ⋯ menu of each agent card and of the agent's top bar.
  The dialog says what stops and how long it can be restored. An "Archived" view on the Agents
  page lists archived agents with "Restore" and "Delete permanently". "Delete permanently" asks
  the user to type the agent's name.

No migration is needed.

## Consequences

- Usage metering and the plan's agent count already skip archived bots, so archiving frees the
  agent slot and the counted storage at once.
- Objects in the object store (uploaded knowledge files) are not deleted by the cascade. This was
  already true of deleting a knowledge base; a storage sweep is a separate follow-up.
- Restoring an agent whose plan limit is now full fails with the plan error, and the Studio says so.
- The 30 days are a constant (`AGENT_RESTORE_DAYS`). A per-plan value can come later.
