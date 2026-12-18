import { NewUsage, newId, UsageKind, UsageMode } from "@wakeel/contracts";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "../client";
import { currentWorkspace } from "./scope";

export type NewUsageEvent = z.input<typeof NewUsage>;

export async function insertUsageEvent(tx: Tx, input: NewUsageEvent): Promise<string> {
  const e = NewUsage.parse(input);
  const id = newId("usg");
  if (e.sourceKey) {
    const inserted = await tx.execute(sql`insert into usage_sources (workspace_id, source_key, usage_id)
      values (${currentWorkspace}, ${e.sourceKey}, ${id}) on conflict do nothing returning usage_id`);
    if (!inserted.rows.length) {
      const prior = await tx.execute(sql`select usage_id from usage_sources where source_key = ${e.sourceKey}`);
      return z.string().parse(prior.rows[0]?.["usage_id"]);
    }
  }
  await tx.execute(sql`insert into usage_events
      (id, workspace_id, bot_id, kind, quantity, unit, model, cost_micro_usd, mode, conversation_id, turn_id, detail)
    values (${id}, ${currentWorkspace}, ${e.botId ?? null}, ${e.kind}, ${e.quantity}, ${e.unit}, ${e.model ?? null},
      ${e.costMicroUsd}, ${e.mode}, ${e.conversationId ?? null}, ${e.turnId ?? null}, ${JSON.stringify(e.detail)}::jsonb)`);
  return id;
}

/** Called after inserting an inbound user message, in the same conversation transaction. */
export async function countConversationUsage(tx: Tx, conversationId: string) {
  const record = (
    await tx.execute(sql`select c.bot_id, c.mode,
    to_char(now() at time zone 'UTC', 'YYYY-MM') as period,
    (select count(*)::int from messages m where m.conversation_id = c.id and m.direction = 'in'
      and m.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') as user_messages
    from conversations c where c.id=${conversationId} for update`)
  ).rows[0];
  if (!record || Number(record["user_messages"]) < 2) return;
  await insertUsageEvent(tx, {
    kind: "conversation",
    quantity: 1,
    unit: "conversations",
    botId: z.string().parse(record["bot_id"]),
    conversationId,
    mode: UsageMode.parse(record["mode"]),
    sourceKey: `conversation:${conversationId}:${record["period"]}`,
  });
}

/** Live usage is the only source of billable aggregates. */
export async function usageTotals(tx: Tx, from: Date, until: Date) {
  const result = await tx.execute(sql`with events as (select * from usage_events where mode='live'
      and at >= ${from.toISOString()}::timestamptz and at < ${until.toISOString()}::timestamptz
    ), occupancy as (
      select distinct on (e.bot_id, e.kind) e.kind, e.quantity, e.cost_micro_usd from events e
      join bots b on b.id=e.bot_id and b.archived_at is null
      where e.kind in ('table_rows', 'kb_storage_bytes')
      order by e.bot_id, e.kind, e.at desc, e.id desc
    ), measured as (
      select kind, quantity, cost_micro_usd from events where kind not in ('table_rows', 'kb_storage_bytes')
      union all select * from occupancy
    ) select kind, sum(quantity)::float8 as quantity, sum(cost_micro_usd)::text as cost from measured
    group by kind order by kind`);
  return result.rows.map((row) => ({
    kind: UsageKind.parse(row["kind"]),
    quantity: z.number().parse(row["quantity"]),
    costMicroUsd: Number(z.string().parse(row["cost"])),
  }));
}

/** The longest range a usage read covers: a quarter, so one request stays a bounded scan. */
export const USAGE_RANGE_MAX_DAYS = 92;

const isoDay = z.iso.date();

/**
 * Consumption per UTC day, bot, kind and mode between `from` and `until`, both inclusive (ADR-099
 * §6). Read from the events, so today counts before its roll-up exists. Occupancy (storage,
 * table rows) is a level, not a sum, so it is left out; `usageTotals` reports it.
 */
export async function usageByDay(
  tx: Tx,
  from: string,
  until: string,
): Promise<
  {
    day: string;
    botId: string | null;
    kind: z.infer<typeof UsageKind>;
    mode: z.infer<typeof UsageMode>;
    quantity: number;
  }[]
> {
  const start = Date.parse(isoDay.parse(from));
  const end = Date.parse(isoDay.parse(until));
  const days = (end - start) / 86_400_000 + 1;
  if (days < 1 || days > USAGE_RANGE_MAX_DAYS)
    throw new RangeError(`A usage range is 1 to ${USAGE_RANGE_MAX_DAYS} days`);
  const result = await tx.execute(sql`select to_char((at at time zone 'UTC')::date, 'YYYY-MM-DD') as day,
      bot_id as "botId", kind, mode, sum(quantity)::float8 as quantity
    from usage_events
    where at >= ${from}::date::timestamp at time zone 'UTC'
      and at < (${until}::date + 1)::timestamp at time zone 'UTC'
      and kind not in ('kb_storage_bytes', 'table_rows')
    group by 1, 2, 3, 4
    order by 1, 3, 4, 2 nulls first`);
  return result.rows.map((row) => ({
    day: isoDay.parse(row["day"]),
    botId: row["botId"] === null ? null : String(row["botId"]),
    kind: UsageKind.parse(row["kind"]),
    mode: UsageMode.parse(row["mode"]),
    quantity: z.number().parse(row["quantity"]),
  }));
}

/**
 * ADR-120 §2: images this workspace made since the start of the UTC month, in every mode, for the
 * monthly image limit. Emulator images cost the platform the same, so they count towards the cap
 * (they are still never billed: billing reads only live usage).
 */
export async function imagesThisMonth(tx: Tx, now: Date): Promise<number> {
  const result = await tx.execute(sql`select coalesce(sum(quantity), 0)::float8 as n from usage_events
    where kind = 'images' and at >= date_trunc('month', ${now.toISOString()}::timestamptz at time zone 'UTC') at time zone 'UTC'`);
  return z.number().parse(result.rows[0]?.["n"]);
}
