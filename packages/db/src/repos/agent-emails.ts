import type { AgentRunEvent, Json } from "@wakeel/contracts";
import { sql } from "drizzle-orm";
import type { Tx } from "../client";
import { insertAgentEvents } from "./agents";
import { currentWorkspace } from "./scope";

/** ADR-130 §6: e-mails an agent may send customers. Alerts to the team are one per event instead. */
export const EMAILS_PER_CONVERSATION = 10;
export const EMAILS_PER_WORKSPACE_DAY = 500;

/** Whether one more customer e-mail fits both daily limits. */
export async function emailWithinLimits(tx: Tx, conversationId: string): Promise<boolean> {
  const result = await tx.execute<{ conversation: number; workspace: number }>(sql`
    select count(*) filter (where conversation_id = ${conversationId})::int as conversation,
      count(*)::int as workspace
    from agent_emails
    where workspace_id = ${currentWorkspace} and kind = 'customer' and created_at > now() - interval '1 day'
  `);
  const used = result.rows[0] ?? { conversation: 0, workspace: 0 };
  return used.conversation < EMAILS_PER_CONVERSATION && used.workspace < EMAILS_PER_WORKSPACE_DAY;
}

/** Records an e-mail before it leaves. False when this key was already sent. */
export async function claimAgentEmail(
  tx: Tx,
  input: { key: string; conversationId: string; kind: "customer" | "alert" },
): Promise<boolean> {
  await tx.execute(sql`
    insert into agent_emails (workspace_id, send_key, conversation_id, kind)
    values (${currentWorkspace}, ${input.key}, ${input.conversationId}, ${input.kind})
    on conflict do nothing
  `);
  const row = await tx.execute<{ sent: boolean }>(sql`
    select sent_at is not null as sent from agent_emails
    where workspace_id = ${currentWorkspace} and send_key = ${input.key}
  `);
  return row.rows[0]?.sent === false;
}

export async function markAgentEmailSent(tx: Tx, key: string): Promise<void> {
  await tx.execute(sql`
    update agent_emails set sent_at = now() where workspace_id = ${currentWorkspace} and send_key = ${key}
  `);
}

/** Forgets an e-mail the mail server certainly did not take, so it does not count. */
export async function releaseAgentEmail(tx: Tx, key: string): Promise<void> {
  await tx.execute(sql`
    delete from agent_emails where workspace_id = ${currentWorkspace} and send_key = ${key} and sent_at is null
  `);
}

/** Whether this turn answers the conversation's first message. */
export async function isFirstMessageTurn(tx: Tx, conversationId: string, turnId: string): Promise<boolean> {
  const result = await tx.execute<{ first: boolean }>(sql`
    select turn_id = ${turnId} as first from inbound_events
    where conversation_id = ${conversationId} and kind = 'message' order by seq limit 1
  `);
  return result.rows[0]?.first === true;
}

export interface AgentAlertFacts {
  turnStatus: string;
  handoff: Record<string, Json>;
  user: Record<string, Json>;
  /** The first inbound message's payload, with the host's metadata. */
  firstMessage: Record<string, Json>;
}

/** What a staff alert says, read when it is sent so a queued job holds no customer data. */
export async function agentAlertFacts(
  tx: Tx,
  conversationId: string,
  turnId: string,
): Promise<AgentAlertFacts | undefined> {
  const result = await tx.execute<{ status: string; handoff: unknown; attributes: unknown; payload: unknown }>(sql`
    select t.status, c.handoff, u.attributes,
      (select e.payload from inbound_events e
        where e.conversation_id = c.id and e.kind = 'message' order by e.seq limit 1) as payload
    from turns t
    join conversations c on c.id = t.conversation_id
    join end_users u on u.id = c.end_user_id
    where t.id = ${turnId} and c.id = ${conversationId}
  `);
  const row = result.rows[0];
  if (!row) return undefined;
  const object = (v: unknown) => (v !== null && typeof v === "object" ? (v as Record<string, Json>) : {});
  return {
    turnStatus: row.status,
    handoff: object(row.handoff),
    user: object(row.attributes),
    firstMessage: object(row.payload),
  };
}

/** Adds one event after a turn's last, for work that finishes after the turn. */
export async function appendAgentEvent(
  tx: Tx,
  input: { botId: string; conversationId: string; turnId: string; event: AgentRunEvent },
): Promise<void> {
  const last = await tx.execute<{ next: number }>(sql`
    select coalesce(max(seq) + 1, 0)::int as next from agent_events where turn_id = ${input.turnId}
  `);
  const { event, ...at } = input;
  await insertAgentEvents(tx, { ...at, fromSeq: last.rows[0]?.next ?? 0, events: [event] });
}
