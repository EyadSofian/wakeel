import type { Redis } from "ioredis";

/**
 * Per-workspace ingest slots (ADR-087 §7, build-plan 8.19). BullMQ's group concurrency is a paid
 * feature, so each workspace gets `limit` lease keys in Redis; a stage runs only while it holds one.
 * A lease expires on its own, so a worker that crashes mid-stage frees its slot after `ttlMs`.
 */

/** Stages one workspace may run at once: four saturate a 1 M tokens-per-minute embedding quota. */
export const INGEST_SLOTS = 4;

/** Longer than any stage takes; only a crashed worker's slot waits this long to free itself. */
export const INGEST_SLOT_TTL_MS = 15 * 60_000;

export interface SlotStore {
  /** Sets `key` to `value` for `ttlMs` only if it is unset; true when this call set it. */
  claim(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** Deletes `key` only while it still holds `value`. */
  free(key: string, value: string): Promise<void>;
}

export interface Slot {
  key: string;
  holder: string;
}

export function workspaceSlots(store: SlotStore, options: { limit: number; ttlMs: number }) {
  return {
    /** A free slot for `holder`, or undefined when the workspace already runs `limit` stages. */
    async acquire(workspaceId: string, holder: string): Promise<Slot | undefined> {
      for (let i = 0; i < options.limit; i++) {
        const key = `kb-ingest:slot:${workspaceId}:${i}`;
        if (await store.claim(key, holder, options.ttlMs)) return { key, holder };
      }
      return undefined;
    },
    async release(slot: Slot): Promise<void> {
      await store.free(slot.key, slot.holder);
    },
  };
}

export type WorkspaceSlots = ReturnType<typeof workspaceSlots>;

/**
 * Redis leases: SET NX PX claims a slot atomically. Freeing compares then deletes in two commands;
 * the gap only matters when a lease already expired and was re-taken within it, and then the
 * newcomer loses at most its slot early, never another workspace's.
 */
export function redisSlotStore(redis: Redis): SlotStore {
  return {
    async claim(key, value, ttlMs) {
      return (await redis.set(key, value, "PX", ttlMs, "NX")) === "OK";
    },
    async free(key, value) {
      if ((await redis.get(key)) === value) await redis.del(key);
    },
  };
}

/** For tests: the same contract on a map, with an injectable clock. */
export function memorySlotStore(now: () => number): SlotStore {
  const leases = new Map<string, { value: string; until: number }>();
  return {
    async claim(key, value, ttlMs) {
      const held = leases.get(key);
      if (held && held.until > now()) return false;
      leases.set(key, { value, until: now() + ttlMs });
      return true;
    },
    async free(key, value) {
      if (leases.get(key)?.value === value) leases.delete(key);
    },
  };
}
