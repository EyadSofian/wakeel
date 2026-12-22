import { createHash } from "node:crypto";
import {
  AgentAppearance,
  AgentRunEvent,
  type AgentRunEventInput,
  AgentSpec,
  AppError,
  type FieldError,
  KnowledgeBaseId,
  newId,
  TableId,
} from "@wakeel/contracts";
import { desc, eq, sql } from "drizzle-orm";
import type { Tx } from "../client";
import { bots, botVersions } from "../schema/bots";
import { rethrowUnique } from "./errors";
import { currentWorkspace } from "./scope";
import { canonicalJson, getStoredVersion, type VersionSummary } from "./versions";

/**
 * Studio v2 agents (ADR-079, migration 0026): the draft spec, publishing it as a version, the
 * LangGraph checkpoint store and the run events. Every function runs inside `withWorkspace`; the
 * tables carry the standard tenant policy.
 */

// Drafts -----------------------------------------------------------------------------------------

export interface AgentDraft {
  botId: string;
  rev: number;
  spec: AgentSpec;
  updatedAt: Date;
}

function toDraft(row: Record<string, unknown>): AgentDraft {
  return {
    botId: String(row["bot_id"]),
    rev: Number(row["rev"]),
    spec: AgentSpec.parse(row["spec"]),
    updatedAt: new Date(row["updated_at"] as string),
  };
}

/** A new bot whose draft is `spec`. The slug is unique per workspace. */
export async function createAgent(
  tx: Tx,
  input: { name: string; slug: string; spec: AgentSpec; createdBy: string | null; defaultLocale?: string },
): Promise<{ botId: string; draft: AgentDraft }> {
  const spec = AgentSpec.parse(input.spec);
  const [row] = await tx
    .insert(bots)
    .values({
      id: newId("bot"),
      workspaceId: currentWorkspace,
      name: input.name,
      slug: input.slug,
      defaultLocale: input.defaultLocale ?? "ar",
      settings: {},
    })
    .returning({ id: bots.id })
    .catch(rethrowUnique({ bots_workspace_id_slug_key: "slug" }));
  if (!row) throw new Error("insert returned no row");
  const result = await tx.execute(sql`insert into agent_drafts (workspace_id, bot_id, rev, spec, updated_by)
    values (${currentWorkspace}, ${row.id}, 0, ${JSON.stringify(spec)}::jsonb, ${input.createdBy})
    returning bot_id, rev, spec, updated_at`);
  return { botId: row.id, draft: toDraft(result.rows[0] as Record<string, unknown>) };
}

/** The bot's agent draft; `undefined` for a bot that is not an agent. */
export async function findAgentDraft(tx: Tx, botId: string): Promise<AgentDraft | undefined> {
  const result = await tx.execute(sql`select bot_id, rev, spec, updated_at from agent_drafts where bot_id = ${botId}`);
  const row = result.rows[0];
  return row ? toDraft(row) : undefined;
}

export async function getAgentDraft(tx: Tx, botId: string): Promise<AgentDraft> {
  const draft = await findAgentDraft(tx, botId);
  if (!draft) throw new AppError("not_found");
  return draft;
}

/** Replaces the draft when `expectedRev` is the saved revision; otherwise `revision_conflict`. */
export async function saveAgentDraft(
  tx: Tx,
  input: { botId: string; expectedRev: number; spec: unknown; userId: string | null },
): Promise<AgentDraft> {
  const spec = AgentSpec.parse(input.spec);
  const result = await tx.execute(sql`update agent_drafts
    set spec = ${JSON.stringify(spec)}::jsonb, rev = rev + 1, updated_by = ${input.userId}, updated_at = now()
    where bot_id = ${input.botId} and rev = ${input.expectedRev}
    returning bot_id, rev, spec, updated_at`);
  const row = result.rows[0];
  if (!row) {
    const current = await getAgentDraft(tx, input.botId);
    throw new AppError(
      "revision_conflict",
      {},
      {
        detail: `Your copy is based on revision ${input.expectedRev}; the saved revision is ${current.rev}.`,
        current: { rev: current.rev, doc: current.spec },
      },
    );
  }
  await tx.update(bots).set({ name: spec.name, updatedAt: new Date() }).where(eq(bots.id, input.botId));
  return toDraft(row);
}

/**
 * What a spec points at that this bot does not own: knowledge bases and tables of another bot, or
 * ones that were deleted. Checked on publish, and shown in the Studio before that.
 */
export async function agentReferenceIssues(tx: Tx, botId: string, spec: AgentSpec): Promise<FieldError[]> {
  const kbs = await tx.execute(sql`select id from knowledge_bases where bot_id = ${botId}`);
  const tables = await tx.execute(sql`select id from bot_tables where bot_id = ${botId}`);
  const kbIds = new Set(kbs.rows.map((r) => KnowledgeBaseId.parse(r["id"])));
  const tableIds = new Set(tables.rows.map((r) => TableId.parse(r["id"])));
  const issues: FieldError[] = [];
  spec.knowledge.forEach((k, i) => {
    if (!kbIds.has(k.kbId))
      issues.push({
        path: `knowledge[${i}].kbId`,
        code: "unknown_knowledge_base",
        message: `Knowledge "${k.name}" points at a knowledge base this agent does not have`,
      });
  });
  spec.tools.forEach((t, i) => {
    if (t.kind === "table" && !tableIds.has(t.tableId))
      issues.push({
        path: `tools[${i}].tableId`,
        code: "unknown_table",
        message: `Tool "${t.name}" points at a table this agent does not have`,
      });
  });
  if (spec.alerts) {
    const mailbox = await tx.execute(
      sql`select 1 from integration_connections where id = ${spec.alerts.connectionId} and provider = 'email'`,
    );
    if (mailbox.rows.length === 0)
      issues.push({
        path: "alerts.connectionId",
        code: "unknown_connection",
        message: "Team alerts use a mailbox this workspace does not have",
      });
  }
  return issues;
}

/** SHA-256 of the spec's canonical JSON (ADR-036 §2, same rule as workflow versions). */
export function agentSpecHash(spec: AgentSpec): string {
  return createHash("sha256").update(canonicalJson(spec)).digest("hex");
}

/** Publishes the draft as version `n + 1` and makes it live, in one transaction. */
export async function publishAgent(
  tx: Tx,
  input: { botId: string; label: string; notes?: string; userId: string | null },
): Promise<VersionSummary> {
  // Serialise publishes of one bot, so two never take the same number.
  await tx.select({ id: bots.id }).from(bots).where(eq(bots.id, input.botId)).for("update");
  const draft = await getAgentDraft(tx, input.botId);
  const issues = await agentReferenceIssues(tx, input.botId, draft.spec);
  if (issues.length > 0) throw new AppError("definition_invalid", { count: issues.length }, { errors: issues });
  const [last] = await tx
    .select({ number: botVersions.number })
    .from(botVersions)
    .where(eq(botVersions.botId, input.botId))
    .orderBy(desc(botVersions.number))
    .limit(1);
  const [row] = await tx
    .insert(botVersions)
    .values({
      id: newId("ver"),
      workspaceId: currentWorkspace,
      botId: input.botId,
      number: (last?.number ?? 0) + 1,
      label: input.label,
      notes: input.notes ?? "",
      // The column is typed for workflow definitions; an agent version stores its spec as is.
      definition: draft.spec as never,
      definitionHash: agentSpecHash(draft.spec),
      createdBy: input.userId,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  await tx.update(bots).set({ publishedVersionId: row.id, updatedAt: new Date() }).where(eq(bots.id, input.botId));
  return {
    id: row.id,
    botId: row.botId,
    number: row.number,
    label: row.label,
    notes: row.notes,
    definitionHash: row.definitionHash,
    createdBy: row.createdBy,
    createdByName: null,
    createdAt: row.createdAt,
  };
}

/** The spec stored in a published version. */
export async function loadAgentVersion(tx: Tx, versionId: string): Promise<AgentSpec> {
  const [row] = await tx
    .select({ definition: botVersions.definition })
    .from(botVersions)
    .where(eq(botVersions.id, versionId));
  if (!row) throw new AppError("not_found");
  return AgentSpec.parse(row.definition);
}

/**
 * Makes an earlier agent version live again (ADR-099 §1). Only the bot's pointer moves; agent
 * conversations follow on their next turn. The version must still pass the same reference check
 * as publish, so a rollback never makes live a spec whose knowledge or tables were deleted.
 */
export async function rollbackAgent(
  tx: Tx,
  botId: string,
  versionId: string,
): Promise<{ from: string | null; to: VersionSummary }> {
  const [locked] = await tx
    .select({ publishedVersionId: bots.publishedVersionId })
    .from(bots)
    .where(eq(bots.id, botId))
    .for("update");
  if (!locked) throw new AppError("not_found");
  const { document, ...version } = await getStoredVersion(tx, botId, versionId);
  const spec = AgentSpec.parse(document);
  const issues = await agentReferenceIssues(tx, botId, spec);
  if (issues.length > 0) throw new AppError("definition_invalid", { count: issues.length }, { errors: issues });
  await tx.update(bots).set({ publishedVersionId: version.id, updatedAt: new Date() }).where(eq(bots.id, botId));
  return { from: locked.publishedVersionId, to: version };
}

/**
 * Copies an agent version's spec into the draft as its next revision (ADR-099 §1). The live
 * version is unchanged; the builder reviews the draft and publishes it when ready.
 */
export async function restoreAgentVersion(
  tx: Tx,
  input: { botId: string; versionId: string; userId: string | null },
): Promise<{ rev: number; number: number }> {
  const { document, number } = await getStoredVersion(tx, input.botId, input.versionId);
  const spec = AgentSpec.parse(document);
  const result = await tx.execute(sql`update agent_drafts
    set spec = ${JSON.stringify(spec)}::jsonb, rev = rev + 1, updated_by = ${input.userId}, updated_at = now()
    where bot_id = ${input.botId}
    returning rev`);
  const row = result.rows[0];
  if (!row) throw new AppError("not_found");
  await tx.update(bots).set({ name: spec.name, updatedAt: new Date() }).where(eq(bots.id, input.botId));
  return { rev: Number(row["rev"]), number };
}

/** The spec a conversation runs: its pinned version, or the draft when it has none (Studio test chat). */
export async function agentSpecFor(tx: Tx, botId: string, versionId: string | null): Promise<AgentSpec | undefined> {
  if (versionId === null) return (await findAgentDraft(tx, botId))?.spec;
  const [row] = await tx
    .select({ definition: botVersions.definition })
    .from(botVersions)
    .where(eq(botVersions.id, versionId));
  if (!row) return undefined;
  const parsed = AgentSpec.safeParse(row.definition);
  return parsed.success ? parsed.data : undefined;
}

// Checkpoints ------------------------------------------------------------------------------------

export interface CheckpointRecord {
  threadId: string;
  ns: string;
  id: string;
  parentId: string | null;
  checkpointType: string;
  checkpoint: Uint8Array;
  metadataType: string;
  metadata: Uint8Array;
}

export interface CheckpointWriteRecord {
  threadId: string;
  ns: string;
  checkpointId: string;
  taskId: string;
  taskPath: string;
  idx: number;
  channel: string;
  valueType: string;
  value: Uint8Array;
}

/** Checkpoints kept per thread and namespace; older ones are deleted, we never travel back further. */
export const CHECKPOINTS_KEPT = 12;

function toCheckpoint(row: Record<string, unknown>): CheckpointRecord {
  return {
    threadId: String(row["thread_id"]),
    ns: String(row["checkpoint_ns"]),
    id: String(row["checkpoint_id"]),
    parentId: row["parent_checkpoint_id"] === null ? null : String(row["parent_checkpoint_id"]),
    checkpointType: String(row["checkpoint_type"]),
    checkpoint: row["checkpoint"] as Uint8Array,
    metadataType: String(row["metadata_type"]),
    metadata: row["metadata"] as Uint8Array,
  };
}

const CHECKPOINT_COLUMNS = sql.raw(
  "thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, checkpoint_type, checkpoint, metadata_type, metadata",
);

/** One checkpoint, or the newest of the thread and namespace when `id` is absent. */
export async function getCheckpoint(
  tx: Tx,
  threadId: string,
  ns: string,
  id?: string,
): Promise<CheckpointRecord | undefined> {
  const result = id
    ? await tx.execute(sql`select ${CHECKPOINT_COLUMNS} from agent_checkpoints
        where thread_id = ${threadId} and checkpoint_ns = ${ns} and checkpoint_id = ${id}`)
    : await tx.execute(sql`select ${CHECKPOINT_COLUMNS} from agent_checkpoints
        where thread_id = ${threadId} and checkpoint_ns = ${ns} order by checkpoint_id desc limit 1`);
  const row = result.rows[0];
  return row ? toCheckpoint(row) : undefined;
}

/** Checkpoints of a thread, newest first. */
export async function listCheckpoints(
  tx: Tx,
  input: { threadId: string; ns?: string; id?: string; before?: string; limit?: number },
): Promise<CheckpointRecord[]> {
  const result = await tx.execute(sql`select ${CHECKPOINT_COLUMNS} from agent_checkpoints
    where thread_id = ${input.threadId}
      ${input.ns === undefined ? sql`` : sql`and checkpoint_ns = ${input.ns}`}
      ${input.id === undefined ? sql`` : sql`and checkpoint_id = ${input.id}`}
      ${input.before === undefined ? sql`` : sql`and checkpoint_id < ${input.before}`}
    order by checkpoint_ns, checkpoint_id desc
    limit ${Math.min(input.limit ?? 100, 100)}`);
  return result.rows.map(toCheckpoint);
}

/** Stores a checkpoint and prunes the thread to the newest `CHECKPOINTS_KEPT`. */
export async function putCheckpoint(tx: Tx, c: CheckpointRecord): Promise<void> {
  await tx.execute(sql`insert into agent_checkpoints
      (workspace_id, thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, checkpoint_type, checkpoint, metadata_type, metadata)
    values (${currentWorkspace}, ${c.threadId}, ${c.ns}, ${c.id}, ${c.parentId}, ${c.checkpointType}, ${Buffer.from(c.checkpoint)},
      ${c.metadataType}, ${Buffer.from(c.metadata)})
    on conflict (workspace_id, thread_id, checkpoint_ns, checkpoint_id) do update
      set parent_checkpoint_id = excluded.parent_checkpoint_id, checkpoint_type = excluded.checkpoint_type,
          checkpoint = excluded.checkpoint, metadata_type = excluded.metadata_type, metadata = excluded.metadata`);
  const old = sql`select checkpoint_id from agent_checkpoints where thread_id = ${c.threadId} and checkpoint_ns = ${c.ns}
    order by checkpoint_id desc offset ${CHECKPOINTS_KEPT}`;
  await tx.execute(sql`delete from agent_checkpoint_writes where thread_id = ${c.threadId} and checkpoint_ns = ${c.ns}
    and checkpoint_id in (${old})`);
  await tx.execute(sql`delete from agent_checkpoints where thread_id = ${c.threadId} and checkpoint_ns = ${c.ns}
    and checkpoint_id in (${old})`);
}

export async function listCheckpointWrites(
  tx: Tx,
  threadId: string,
  ns: string,
  checkpointId: string,
): Promise<CheckpointWriteRecord[]> {
  const result =
    await tx.execute(sql`select thread_id, checkpoint_ns, checkpoint_id, task_id, task_path, idx, channel, value_type, value
    from agent_checkpoint_writes where thread_id = ${threadId} and checkpoint_ns = ${ns} and checkpoint_id = ${checkpointId}`);
  return result.rows.map((r) => ({
    threadId: String(r["thread_id"]),
    ns: String(r["checkpoint_ns"]),
    checkpointId: String(r["checkpoint_id"]),
    taskId: String(r["task_id"]),
    taskPath: String(r["task_path"]),
    idx: Number(r["idx"]),
    channel: String(r["channel"]),
    valueType: String(r["value_type"]),
    value: r["value"] as Uint8Array,
  }));
}

/**
 * Stores pending writes. A regular write (idx ≥ 0) is kept as first written, so a task that runs
 * again cannot change what it already recorded; special writes (idx < 0: errors, interrupts,
 * resume values) replace the earlier one, as LangGraph's own savers do.
 */
export async function putCheckpointWrites(tx: Tx, writes: CheckpointWriteRecord[]): Promise<void> {
  for (const w of writes) {
    const values = sql`(${currentWorkspace}, ${w.threadId}, ${w.ns}, ${w.checkpointId}, ${w.taskId}, ${w.taskPath}, ${w.idx}, ${w.channel}, ${w.valueType}, ${Buffer.from(w.value)})`;
    await tx.execute(sql`insert into agent_checkpoint_writes
        (workspace_id, thread_id, checkpoint_ns, checkpoint_id, task_id, task_path, idx, channel, value_type, value)
      values ${values}
      on conflict (workspace_id, thread_id, checkpoint_ns, checkpoint_id, task_id, idx) do ${
        w.idx < 0
          ? sql`update set channel = excluded.channel, value_type = excluded.value_type, value = excluded.value, task_path = excluded.task_path`
          : sql`nothing`
      }`);
  }
}

export async function deleteCheckpointThread(tx: Tx, threadId: string): Promise<void> {
  await tx.execute(sql`delete from agent_checkpoint_writes where thread_id = ${threadId}`);
  await tx.execute(sql`delete from agent_checkpoints where thread_id = ${threadId}`);
}

// Run events -------------------------------------------------------------------------------------

/** Appends a turn's events after `fromSeq`; token events are not stored. Returns the next seq. */
export async function insertAgentEvents(
  tx: Tx,
  input: { botId: string; conversationId: string; turnId: string; fromSeq: number; events: AgentRunEventInput[] },
): Promise<number> {
  let seq = input.fromSeq;
  for (const raw of input.events) {
    if (raw.type === "token") continue;
    const event = AgentRunEvent.parse(raw);
    const at = "at" in event ? event.at : new Date().toISOString();
    await tx.execute(sql`insert into agent_events (workspace_id, bot_id, conversation_id, turn_id, seq, type, event, at)
      values (${currentWorkspace}, ${input.botId}, ${input.conversationId}, ${input.turnId}, ${seq}, ${event.type},
        ${JSON.stringify(event)}::jsonb, ${at})
      on conflict (turn_id, seq) do nothing`);
    seq += 1;
  }
  return seq;
}

export async function listTurnEvents(tx: Tx, turnId: string): Promise<AgentRunEvent[]> {
  const result = await tx.execute(sql`select event from agent_events where turn_id = ${turnId} order by seq`);
  return result.rows.map((r) => AgentRunEvent.parse(r["event"]));
}

/** One row of the Runs screen: a turn with its outcome, read from its last event. */
export interface AgentRunSummary {
  turnId: string;
  conversationId: string;
  mode: "live" | "emulator" | "eval";
  startedAt: Date;
  status: "completed" | "waiting_approval" | "stopped" | "failed" | "running";
  ms: number | null;
  input: string;
  tokens: { input: number; output: number } | null;
  toolCalls: number;
  errors: number;
}

/** A bot's recent turns, newest first; `before` is an ISO time to continue below. */
export async function listAgentRuns(
  tx: Tx,
  input: { botId: string; before?: string; limit?: number; status?: "failed" },
): Promise<AgentRunSummary[]> {
  const limit = Math.min(input.limit ?? 50, 100);
  const result = await tx.execute(sql`
    with runs as (
      select e.turn_id, e.conversation_id, min(e.at) as started_at,
        (array_agg(e.event order by e.seq desc) filter (where e.type = 'run_finished'))[1] as finished,
        count(*) filter (where e.type = 'tool_finished') as tool_calls,
        count(*) filter (where (e.type = 'tool_finished' and (e.event->>'ok')::boolean = false)
          or (e.type = 'step_finished' and e.event ? 'error')) as errors
      from agent_events e
      where e.bot_id = ${input.botId}
        ${input.before ? sql`and e.at < ${input.before}` : sql``}
      group by e.turn_id, e.conversation_id
    )
    select r.*, c.mode, (
      select m.payload->>'text' from messages m
      where m.conversation_id = r.conversation_id and m.direction = 'in' and m.created_at <= r.started_at
      order by m.created_at desc limit 1
    ) as input
    from runs r join conversations c on c.id = r.conversation_id
    ${input.status === "failed" ? sql`where (r.finished->>'status') in ('failed', 'stopped') or r.errors > 0` : sql``}
    order by r.started_at desc
    limit ${limit}`);
  return result.rows.map((r) => {
    const finished = r["finished"] as {
      status?: string;
      ms?: number;
      tokens?: { input?: number; output?: number };
    } | null;
    return {
      turnId: String(r["turn_id"]),
      conversationId: String(r["conversation_id"]),
      mode: r["mode"] as AgentRunSummary["mode"],
      startedAt: new Date(r["started_at"] as string),
      status: (finished?.status ?? "running") as AgentRunSummary["status"],
      ms: finished?.ms ?? null,
      input: String(r["input"] ?? ""),
      tokens: finished?.tokens ? { input: finished.tokens.input ?? 0, output: finished.tokens.output ?? 0 } : null,
      toolCalls: Number(r["tool_calls"]),
      errors: Number(r["errors"]),
    };
  });
}

// Listing ----------------------------------------------------------------------------------------

export interface AgentListItem {
  botId: string;
  name: string;
  summary: string;
  /** The icon and colour people chose, or null for the default look. */
  appearance: AgentAppearance | null;
  model: string;
  knowledge: number;
  tools: number;
  subagents: number;
  publishedVersionId: string | null;
  updatedAt: Date;
}

/** The workspace's agents, most recently changed first. */
export async function listAgents(tx: Tx): Promise<AgentListItem[]> {
  const result =
    await tx.execute(sql`select b.id, b.name, b.published_version_id, greatest(b.updated_at, d.updated_at) as updated_at,
      d.spec->>'summary' as summary, d.spec->'model'->>'id' as model, d.spec->'appearance' as appearance,
      jsonb_array_length(coalesce(d.spec->'knowledge', '[]')) as knowledge,
      jsonb_array_length(coalesce(d.spec->'tools', '[]')) as tools,
      jsonb_array_length(coalesce(d.spec->'subagents', '[]')) as subagents
    from bots b join agent_drafts d on d.bot_id = b.id
    where b.archived_at is null
    order by updated_at desc, b.id desc
    limit 500`);
  return result.rows.map((r) => ({
    botId: String(r["id"]),
    name: String(r["name"]),
    summary: String(r["summary"] ?? ""),
    appearance: AgentAppearance.safeParse(r["appearance"]).data ?? null,
    model: String(r["model"] ?? ""),
    knowledge: Number(r["knowledge"]),
    tools: Number(r["tools"]),
    subagents: Number(r["subagents"]),
    publishedVersionId: r["published_version_id"] === null ? null : String(r["published_version_id"]),
    updatedAt: new Date(r["updated_at"] as string),
  }));
}

export interface ArchivedAgentItem {
  botId: string;
  name: string;
  appearance: AgentAppearance | null;
  archivedAt: Date;
}

/** The workspace's archived agents (ADR-090), most recently archived first. */
export async function listArchivedAgents(tx: Tx): Promise<ArchivedAgentItem[]> {
  const result = await tx.execute(sql`select b.id, b.name, b.archived_at, d.spec->'appearance' as appearance
    from bots b join agent_drafts d on d.bot_id = b.id
    where b.archived_at is not null
    order by b.archived_at desc, b.id desc
    limit 500`);
  return result.rows.map((r) => ({
    botId: String(r["id"]),
    name: String(r["name"]),
    appearance: AgentAppearance.safeParse(r["appearance"]).data ?? null,
    archivedAt: new Date(r["archived_at"] as string),
  }));
}

/** One agent's live traffic on one UTC day (the home cards' numbers and sparklines). */
export interface AgentActivityDay {
  botId: string;
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  /** Turns answered: one per message a person sent. */
  messages: number;
  /** Turns that failed. */
  errors: number;
}

/**
 * Live traffic per agent and day since `since`. Emulator and eval conversations are not counted
 * (CLAUDE.md §9: test traffic is never counted as live). Days without traffic are absent.
 */
export async function agentActivity(tx: Tx, since: Date): Promise<AgentActivityDay[]> {
  const result = await tx.execute(sql`
    select t.bot_id,
      to_char(t.started_at at time zone 'UTC', 'YYYY-MM-DD') as day,
      count(*)::int as messages,
      (count(*) filter (where t.status = 'failed'))::int as errors
    from turns t
    join conversations c on c.id = t.conversation_id and c.workspace_id = t.workspace_id
    where c.mode = 'live' and t.started_at >= ${since.toISOString()}
    group by t.bot_id, day
    order by day`);
  return result.rows.map((r) => ({
    botId: String(r["bot_id"]),
    day: String(r["day"]),
    messages: Number(r["messages"]),
    errors: Number(r["errors"]),
  }));
}
