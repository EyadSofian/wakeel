import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  type ChannelVersions,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointPendingWrite,
  type CheckpointTuple,
  compareWritesSortKeys,
  type PendingWrite,
  WRITES_IDX_MAP,
  writesSortKey,
} from "@langchain/langgraph-checkpoint";

/**
 * LangGraph's checkpoint saver over our own tables (migration 0025), so the conversation memory of
 * every agent sits under the tenant policy, inside `withWorkspace`, and is deleted with its
 * conversation. The worker implements `CheckpointStore` with the `packages/db` functions; tests use
 * the in-memory store below. Behaviour follows LangGraph's `MemorySaver`.
 */

export interface StoredCheckpoint {
  threadId: string;
  ns: string;
  id: string;
  parentId: string | null;
  checkpointType: string;
  checkpoint: Uint8Array;
  metadataType: string;
  metadata: Uint8Array;
}

export interface StoredWrite {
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

export interface CheckpointStore {
  get(threadId: string, ns: string, id?: string): Promise<StoredCheckpoint | undefined>;
  list(input: {
    threadId: string;
    ns?: string;
    id?: string;
    before?: string;
    limit?: number;
  }): Promise<StoredCheckpoint[]>;
  put(checkpoint: StoredCheckpoint): Promise<void>;
  writes(threadId: string, ns: string, checkpointId: string): Promise<StoredWrite[]>;
  putWrites(writes: StoredWrite[]): Promise<void>;
  deleteThread(threadId: string): Promise<void>;
}

function threadOf(config: RunnableConfig): string {
  const id = config.configurable?.["thread_id"];
  if (typeof id !== "string" || id.length === 0) throw new Error("A checkpoint needs configurable.thread_id");
  return id;
}

export class StoreCheckpointSaver extends BaseCheckpointSaver {
  constructor(private readonly store: CheckpointStore) {
    super();
  }

  async #pendingWrites(c: StoredCheckpoint): Promise<CheckpointPendingWrite[]> {
    const rows = await this.store.writes(c.threadId, c.ns, c.id);
    rows.sort((a, b) =>
      compareWritesSortKeys(writesSortKey(a.taskPath, a.taskId, a.idx), writesSortKey(b.taskPath, b.taskId, b.idx)),
    );
    return Promise.all(
      rows.map(
        async (w) => [w.taskId, w.channel, await this.serde.loadsTyped(w.valueType, w.value)] as CheckpointPendingWrite,
      ),
    );
  }

  async #tuple(c: StoredCheckpoint): Promise<CheckpointTuple> {
    const tuple: CheckpointTuple = {
      config: { configurable: { thread_id: c.threadId, checkpoint_ns: c.ns, checkpoint_id: c.id } },
      checkpoint: (await this.serde.loadsTyped(c.checkpointType, c.checkpoint)) as Checkpoint,
      metadata: (await this.serde.loadsTyped(c.metadataType, c.metadata)) as CheckpointMetadata,
      pendingWrites: await this.#pendingWrites(c),
    };
    if (c.parentId)
      tuple.parentConfig = { configurable: { thread_id: c.threadId, checkpoint_ns: c.ns, checkpoint_id: c.parentId } };
    return tuple;
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = threadOf(config);
    const ns = String(config.configurable?.["checkpoint_ns"] ?? "");
    const id = config.configurable?.["checkpoint_id"] as string | undefined;
    const c = await this.store.get(threadId, ns, id || undefined);
    return c ? this.#tuple(c) : undefined;
  }

  async *list(config: RunnableConfig, options?: CheckpointListOptions): AsyncGenerator<CheckpointTuple> {
    const threadId = threadOf(config);
    const ns = config.configurable?.["checkpoint_ns"] as string | undefined;
    const id = config.configurable?.["checkpoint_id"] as string | undefined;
    const before = options?.before?.configurable?.["checkpoint_id"] as string | undefined;
    const rows = await this.store.list({
      threadId,
      ...(ns === undefined ? {} : { ns }),
      ...(id ? { id } : {}),
      ...(before ? { before } : {}),
      ...(options?.limit === undefined ? {} : { limit: options.limit }),
    });
    for (const row of rows) {
      const tuple = await this.#tuple(row);
      const filter = options?.filter;
      if (
        filter &&
        !Object.entries(filter).every(([k, v]) => (tuple.metadata as Record<string, unknown> | undefined)?.[k] === v)
      )
        continue;
      yield tuple;
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _versions: ChannelVersions,
  ): Promise<RunnableConfig> {
    const threadId = threadOf(config);
    const ns = String(config.configurable?.["checkpoint_ns"] ?? "");
    const [[checkpointType, bytes], [metadataType, meta]] = await Promise.all([
      this.serde.dumpsTyped(checkpoint),
      this.serde.dumpsTyped(metadata),
    ]);
    await this.store.put({
      threadId,
      ns,
      id: checkpoint.id,
      parentId: (config.configurable?.["checkpoint_id"] as string | undefined) ?? null,
      checkpointType,
      checkpoint: bytes,
      metadataType,
      metadata: meta,
    });
    return { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: checkpoint.id } };
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string, taskPath?: string): Promise<void> {
    const threadId = threadOf(config);
    const ns = String(config.configurable?.["checkpoint_ns"] ?? "");
    const checkpointId = config.configurable?.["checkpoint_id"] as string | undefined;
    if (!checkpointId) throw new Error("Pending writes need configurable.checkpoint_id");
    const rows = await Promise.all(
      writes.map(async ([channel, value], i) => {
        const [valueType, bytes] = await this.serde.dumpsTyped(value);
        return {
          threadId,
          ns,
          checkpointId,
          taskId,
          taskPath: taskPath ?? "",
          idx: (WRITES_IDX_MAP as Record<string, number>)[channel] ?? i,
          channel,
          valueType,
          value: bytes,
        } satisfies StoredWrite;
      }),
    );
    await this.store.putWrites(rows);
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.store.deleteThread(threadId);
  }
}

/** The store in memory, with the same keep-first rule for regular writes as the database. */
export function memoryCheckpointStore(): CheckpointStore & { checkpoints: StoredCheckpoint[]; stored: StoredWrite[] } {
  const checkpoints: StoredCheckpoint[] = [];
  const stored: StoredWrite[] = [];
  const key = (w: StoredWrite) => `${w.threadId}|${w.ns}|${w.checkpointId}|${w.taskId}|${w.idx}`;
  return {
    checkpoints,
    stored,
    async get(threadId, ns, id) {
      const rows = checkpoints.filter(
        (c) => c.threadId === threadId && c.ns === ns && (id === undefined || c.id === id),
      );
      return rows.sort((a, b) => (a.id < b.id ? 1 : -1))[0];
    },
    async list({ threadId, ns, id, before, limit }) {
      return checkpoints
        .filter(
          (c) =>
            c.threadId === threadId &&
            (ns === undefined || c.ns === ns) &&
            (id === undefined || c.id === id) &&
            (before === undefined || c.id < before),
        )
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, limit ?? 100);
    },
    async put(c) {
      const at = checkpoints.findIndex((x) => x.threadId === c.threadId && x.ns === c.ns && x.id === c.id);
      if (at >= 0) checkpoints[at] = c;
      else checkpoints.push(c);
    },
    async writes(threadId, ns, checkpointId) {
      return stored.filter((w) => w.threadId === threadId && w.ns === ns && w.checkpointId === checkpointId);
    },
    async putWrites(rows) {
      for (const w of rows) {
        const at = stored.findIndex((x) => key(x) === key(w));
        if (at < 0) stored.push(w);
        else if (w.idx < 0) stored[at] = w;
      }
    },
    async deleteThread(threadId) {
      for (let i = checkpoints.length - 1; i >= 0; i--)
        if (checkpoints[i]?.threadId === threadId) checkpoints.splice(i, 1);
      for (let i = stored.length - 1; i >= 0; i--) if (stored[i]?.threadId === threadId) stored.splice(i, 1);
    },
  };
}
