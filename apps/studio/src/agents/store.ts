import { AgentSpec, type AgentSpecInput } from "@wakeel/contracts/browser";
import { ApiError } from "@wakeel/web/api";
import { createContext, useContext } from "react";
import { createStore, type StoreApi, useStore } from "zustand";
import type { AgentDraftView } from "./api";
import { type Selection, specIssues } from "./model";

/**
 * The open agent's draft (ADR-079 §3): the spec as the builder edits it, saved automatically. Every
 * edit goes through `edit`; a candidate that does not validate stays local and shows its issues,
 * and is saved as soon as it validates. Saves send the revision they were based on, so a second
 * tab or the Architect cannot be overwritten silently: a conflict reloads and says so.
 */

export const SAVE_DELAY_MS = 800;
/** Undo steps kept (ADR-089). */
export const HISTORY_LIMIT = 50;

/** A failed save carries the server's problem title, or null when there was none (offline, a crash): the screen words it. */
/** A failed save keeps the api's problem, so the screen can word it in the session's language. */
export type SaveState =
  | "saved"
  | "pending"
  | "saving"
  | "invalid"
  | { error: { code: string; title: string; fix: string } | null };

export interface AgentState {
  botId: string;
  /** What the builder sees and edits, valid or not. */
  candidate: AgentSpecInput;
  /** The last valid spec: what the graph, the test chat and Publish use. */
  spec: AgentSpec;
  rev: number;
  publishedVersionId: string | null;
  issues: { path: string; message: string }[];
  save: SaveState;
  /** Set when a save found a newer revision and the draft was reloaded. */
  conflict: boolean;
  /** When the last save finished, for "Saved n min ago" (ADR-089). */
  savedAt: number | undefined;
  canUndo: boolean;
  canRedo: boolean;
  selection: Selection;
  select(selection: Selection): void;
  edit(change: (current: AgentSpecInput) => AgentSpecInput): void;
  /** Replaces the draft with one the server returned (the Architect, a reload). */
  replace(view: { rev: number; spec: AgentSpec }): void;
  /** Saves now; resolves when nothing is pending. */
  flush(): Promise<void>;
  dismissConflict(): void;
  setPublished(versionId: string): void;
  /** Goes back one step: an edit, an add, a removal or an Architect change (ADR-089). */
  undo(): void;
  redo(): void;
}

export interface AgentStoreDeps {
  save(rev: number, spec: AgentSpec): Promise<{ rev: number; spec: AgentSpec }>;
  reload(): Promise<AgentDraftView>;
  timers?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
  /** Milliseconds since the epoch; a test passes a fake clock. */
  now?: () => number;
}

export type AgentStore = StoreApi<AgentState>;

export function createAgentStore(view: AgentDraftView, deps: AgentStoreDeps): AgentStore {
  const timers = deps.timers ?? {
    setTimeout: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
    clearTimeout: (h: unknown) => window.clearTimeout(h as number),
  };
  const now = deps.now ?? Date.now;
  let timer: unknown;
  let inFlight: Promise<void> | undefined;
  // Undo history (ADR-089): drafts before the current one, and drafts undone. Edits closer together
  // than the save delay are one step, so typing a word is not a step per letter.
  let past: AgentSpecInput[] = [];
  let future: AgentSpecInput[] = [];
  let lastEditAt = Number.NEGATIVE_INFINITY;

  return createStore<AgentState>((set, get) => {
    async function saveNow(): Promise<void> {
      if (timer !== undefined) timers.clearTimeout(timer);
      timer = undefined;
      if (inFlight) await inFlight;
      const { candidate, rev, save } = get();
      if (save !== "pending") return;
      const parsed = AgentSpec.safeParse(candidate);
      if (!parsed.success) {
        set({ save: "invalid" });
        return;
      }
      set({ save: "saving" });
      inFlight = (async () => {
        try {
          const saved = await deps.save(rev, parsed.data);
          // Edits made while saving stay pending and go out next.
          set((s) => ({
            rev: saved.rev,
            save: s.candidate === candidate ? "saved" : "pending",
            savedAt: now(),
          }));
          if (get().save === "pending") schedule();
        } catch (error) {
          if (error instanceof ApiError && error.code === "revision_conflict") {
            const fresh = await deps.reload();
            // Someone else's draft is the base now; undoing into ours would overwrite it.
            past = [];
            future = [];
            set({
              candidate: fresh.spec,
              spec: fresh.spec,
              rev: fresh.rev,
              issues: [],
              save: "saved",
              conflict: true,
              canUndo: false,
              canRedo: false,
            });
            return;
          }
          set({ save: { error: error instanceof ApiError ? error.problem : null } });
        } finally {
          inFlight = undefined;
        }
      })();
      await inFlight;
    }

    function schedule() {
      if (timer !== undefined) timers.clearTimeout(timer);
      timer = timers.setTimeout(() => void saveNow(), SAVE_DELAY_MS);
    }

    /** Shows `candidate` and saves it once it validates, as an edit does. */
    function show(candidate: AgentSpecInput) {
      const issues = specIssues(candidate);
      const parsed = issues.length === 0 ? AgentSpec.parse(candidate) : undefined;
      set({
        candidate,
        issues,
        save: issues.length === 0 ? "pending" : "invalid",
        ...(parsed ? { spec: parsed } : {}),
        canUndo: past.length > 0,
        canRedo: future.length > 0,
      });
      if (parsed) schedule();
    }

    function remember(previous: AgentSpecInput) {
      past = [...past, previous].slice(-HISTORY_LIMIT);
      future = [];
    }

    return {
      botId: view.botId,
      candidate: view.spec,
      spec: view.spec,
      rev: view.rev,
      publishedVersionId: view.publishedVersionId,
      issues: [],
      save: "saved",
      conflict: false,
      savedAt: undefined,
      canUndo: false,
      canRedo: false,
      selection: { kind: "agent" },
      select: (selection) => set({ selection }),
      edit(change) {
        const previous = get().candidate;
        const candidate = change(previous);
        if (candidate === previous) return;
        const at = now();
        if (at - lastEditAt >= SAVE_DELAY_MS) remember(previous);
        else future = [];
        lastEditAt = at;
        show(candidate);
      },
      replace({ rev, spec }) {
        if (timer !== undefined) timers.clearTimeout(timer);
        timer = undefined;
        remember(get().candidate);
        lastEditAt = Number.NEGATIVE_INFINITY;
        set({ candidate: spec, spec, rev, issues: [], save: "saved", canUndo: true, canRedo: false });
      },
      undo() {
        const previous = past.at(-1);
        if (previous === undefined) return;
        past = past.slice(0, -1);
        future = [...future, get().candidate];
        lastEditAt = Number.NEGATIVE_INFINITY;
        show(previous);
      },
      redo() {
        const next = future.at(-1);
        if (next === undefined) return;
        future = future.slice(0, -1);
        past = [...past, get().candidate];
        lastEditAt = Number.NEGATIVE_INFINITY;
        show(next);
      },
      flush: saveNow,
      dismissConflict: () => set({ conflict: false }),
      setPublished: (versionId) => set({ publishedVersionId: versionId }),
    };
  });
}

export const AgentStoreContext = createContext<AgentStore | null>(null);

export function useAgent<T>(selector: (s: AgentState) => T): T {
  const store = useContext(AgentStoreContext);
  if (!store) throw new Error("useAgent must be used inside an agent page.");
  return useStore(store, selector);
}

export function useAgentStore(): AgentStore {
  const store = useContext(AgentStoreContext);
  if (!store) throw new Error("useAgentStore must be used inside an agent page.");
  return store;
}
