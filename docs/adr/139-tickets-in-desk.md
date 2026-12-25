# ADR-139: Tickets in Desk

**Status:** accepted. Eyad asked for it on 2026-12-25: a customer complains, the agent hands over, a ticket opens, and a person looks into it.
**Changes:** ADR-113 (the inbox) gains a record beside the conversation; ADR-135 §1 gains a Desk page and new groups.
**Builds on:** ADR-114 (the agent seam), ADR-115 (tasks), ADR-136 (who may open Desk)

## Context

After a handoff the conversation waits in the inbox. Nothing says what the problem is, how urgent it is, or whether it was ever solved: once the conversation is resolved it leaves the list. A manager cannot answer "which problems are open, and who has each?".

`CLAUDE.md` §9 rules out building an agent inbox. Eyad reversed that for our own channels with ADR-112 and ADR-113; this stays inside that decision.

## Options

1. **A label on the conversation.** Smallest, but a conversation comes back many times, and each problem needs its own number, person and answer.
2. **Reuse tasks (ADR-115).** A task is something a person promised to do by a date. It has no customer waiting and no conversation that moves with it.
3. **A ticket beside the conversation, moving with it.** Chosen.

## Decision

### 1. When a ticket opens
- The agent's handoff opens one, in the same transaction that puts the conversation in front of people. Its subject is the agent's reason, else its summary, else the customer's last words, else the channel's name.
- A member can open one, about a conversation or on its own.
- A conversation has at most one unsolved ticket; the database enforces it. A second handoff adds to that ticket and frees it for anyone.
- When the agent could not answer at all (not published, workspace blocked), no ticket opens. That is ours to fix, not the customer's problem, and the inbox already says so.

### 2. One path for both
While the conversation is with people, taking, assigning, waiting and solving run the conversation's own actions, and one function writes the result to the ticket. The same function runs when someone acts from the inbox, so the two pages cannot disagree. Locks are taken in one order: conversation, then ticket.

| In the conversation | In the ticket |
|---|---|
| Taken, assigned, released | The assignee changes |
| Set to pending | Waiting |
| The customer writes | Open again |
| Given back to the agent | Keeps its person; the problem is not solved yet |
| Resolved | Solved, with the closing summary as its solution |

### 3. After it is solved
The customer's next message starts a new round and the agent answers. If it hands over again, a new ticket opens. A step-built bot stayed silent here, because its flow was still marked as handed off; the inbox now tells it the handoff is over before it passes on the message.

### 4. Who sees what
`ticket.read` for every role, `ticket.write` for all but viewers, both on the Desk side. As in the inbox, holders of `inbox.assign` see and move everyone's tickets; others see their own and the ones nobody has. A colleague's ticket is "not found".

### 5. The record
Numbers count from 1 in each workspace. The history is append-only: the application role cannot change it. The audit log gets ids, status and priority, never text.

### 6. Desk's column
Inbox, Tickets, Tasks, Contacts; then "Sales" with Deals and Pipelines; then the workspace with Channels, Team and Settings (ADR-140 puts Integrations in the place of Channels). No group holds more than four rows.

## Not in this version
Search, deadlines (SLA), custom statuses, tags, merging and notifications by email. Agents connected through the Bridge keep sending their handoff webhook and open no ticket, because their conversations are not in our inbox.

## Consequences
- Three more small queries on a handoff, and one on each change of a conversation's owner or state.
- Resolving from the inbox solves the ticket. Someone who wants the ticket to stay open sets it to waiting instead.
- Migration 0053 only adds tables, so it is safe to run before the new code.
