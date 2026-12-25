# ADR-135: Two sides of one workspace, Studio and Desk

**Status:** accepted (Eyad, 2026-12-25, in chat: "start the implementation and finish everything"). He chose the name Desk the same day, after turning down Diwan. It is two message keys, so it can still change.
**Changes:** ADR-125 §3 (the workspace column's groups), ADR-112's place for the inbox in the Studio. Adds one field to `ThreadDetail` and one to `ConversationHistoryItem`.
**Builds on:** ADR-086 and ADR-092 (the frame), ADR-113 §6 (the `agent` role), ADR-119 (inbox panes)

## Context

Eyad, 2026-12-25, paraphrased: the deals and the inbox should not be in front of me the moment I sign in. I want a switch: on one side the agents, their conversations and connections, and on the other the inbox, the channels and the deals.

The workspace column shows eleven pages for two different jobs. One person builds agents. Another answers customers and sells. ADR-125 also took the inbox out of an open agent's column, so going from an agent to a customer costs two steps.

"Tickets" were part of the request. Wakeelk has no ticket record. The nearest thing is a conversation's cycle, which is resolved and opens again (ADR-113). Tickets need their own decision, and no empty row is added for them.

## Options

1. **A second app on its own address.** A clean split, but a second build, sign-in return and release, for the same people and the same data. Rejected for now. The two sides share no page, so it stays possible.
2. **Collapsible groups in the one column.** Cheap, but everything is still in front of everybody. Rejected.
3. **One app, two sides, and a switch at the top of the column.** Chosen.

## Decision

### 1. The two sides

| Side | Pages |
|---|---|
| **Studio** | Agents and everything inside an agent; Usage, Workspaces |
| **Desk** | Inbox, Tickets, Tasks, Contacts; under "Sales", Deals and Pipelines; with the workspace, Integrations (ADR-139 §6, ADR-140 §3) |
| Both | Team, Settings |

- Desk is short and names the place where the team works its customers. Botpress and Zoho also sell products called Desk, which Eyad was told before he chose it. Ours always appears as one side of Wakeelk, never as a product name of its own.
- The code calls the sides `build` and `serve`, so a new name changes only messages.
- The workspace, sign-in, data, permissions and every address stay the same. This is navigation, not access control: the API still decides what a member may do. ADR-136 adds which side each member may open.

### 2. The switch

- It sits under the workspace card, on every page, an open agent's included.
- Its two parts are links, so they open in a new tab and work with the keyboard. The current one has `aria-current`.
- The other side opens where the person left it in this tab (an agent's Build page, an open conversation). The current side's own link opens that side's first page.
- In the folded column the two parts stack as icons with their names as tooltips.
- A member who may not read the inbox gets no switch.

### 3. The count on Desk

Desk carries the number of open conversations nobody has taken (`InboxCounts.unassigned`, already limited to what the viewer may see). It is orange, the colour ADR-118 gives to what waits for a person. It is read once a minute while the tab is visible, and live while the inbox is open. The link's name says it in words. In the folded column it becomes a dot.

### 4. Where a person lands

1. The side they used last in this browser.
2. With none yet, Desk's inbox for the `agent` role and Studio for everyone else.

Team and Settings belong to both sides, so they keep the column the person came from. Changing workspace keeps the side.

### 5. Links between the two

- An inbox conversation that an agent has answered links to that agent's copy of it. `ThreadDetail` gains `agent: { botId, conversationId } | null`.
- An agent's conversation that came through one of our channels links to the inbox. `ConversationHistoryItem` gains `inboxThreadId: ThreadId | null`.
- `/b/:botId/runs` accepts `?conversation=`, so the link opens the transcript.
- An id opens nothing by itself. The inbox still answers "not found" for a colleague's private thread, and the transcript still needs `conversation.read`. Every role that reads transcripts reads the inbox too.

## Consequences

- The inbox is one click from anywhere, also from inside an agent, and Studio's column drops from eleven rows to five.
- Every screen with a column changes, so its pictures do too.
- The switch and its words sit in the first load. To keep it inside ADR-102's budget, the Agency and Tables pages now bring their own words, as Web chat does (`usePageCopy`). First load is 196.3 of 197 KB.
- One more small request a minute for people in Studio.
- If the two sides later need separate products, option 1 starts from groups that are already apart.
