import { AgentSpec, type AgentSpecInput } from "@wakeel/contracts";
import { createContext, useContext } from "react";
import { createStore, type StoreApi, useStore } from "zustand";
import { ApiError } from "../api/client";
import type { AgentDraftView } from "./api";
import { type Selection, specIssues } from "./model";

/**
 * The open agent's draft (ADR-079 §3): the spec as the builder edits it, saved automatically. Every
 * edit goes through `edit`; a candidate that does not validate stays local and shows its issues,
 * and is saved as soon as it validates. Saves send the revision they were based on, so a second
 * tab or the Architect cannot be overwritten silently: a conflict reloads and says so.
 */

export const SAVE_DELAY_MS = 800;

export type SaveState = "saved" | "pending" | "saving" | "invalid" | { error: string };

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
  selection: Selection;
  select(selection: Selection): void;
  edit(change: (current: AgentSpecInput) => AgentSpecInput): void;
  /** Replaces the draft with one the server returned (the Architect, a reload). */
  replace(view: { rev: number; spec: AgentSpec }): void;
  /** Saves now; resolves when nothing is pending. */
  flush(): Promise<void>;
  dismissConflict(): void;
  setPublished(versionId: string): void;
}

export interface AgentStoreDeps {
  save(rev: number, spec: AgentSpec): Promise<{ rev: number; spec: AgentSpec }>;
  reload(): Promise<AgentDraftView>;
  timers?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
}

export type AgentStore = StoreApi<AgentState>;

export function createAgentStore(view: AgentDraftView, deps: AgentStoreDeps): AgentStore {
  const timers = deps.timers ?? {
    setTimeout: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
    clearTimeout: (h: unknown) => window.clearTimeout(h as number),
  };
  let timer: unknown;
  let inFlight: Promise<void> | undefined;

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
          set((s) => ({ rev: saved.rev, save: s.candidate === candidate ? "saved" : "pending" }));
          if (get().save === "pending") schedule();
        } catch (error) {
          if (error instanceof ApiError && error.code === "revision_conflict") {
            const fresh = await deps.reload();
            set({ candidate: fresh.spec, spec: fresh.spec, rev: fresh.rev, issues: [], save: "saved", conflict: true });
            return;
          }
          set({ save: { error: error instanceof ApiError ? error.problem.title : "The draft could not be saved" } });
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

    return {
      botId: view.botId,
      candidate: view.spec,
      spec: view.spec,
      rev: view.rev,
      publishedVersionId: view.publishedVersionId,
      issues: [],
      save: "saved",
      conflict: false,
      selection: { kind: "agent" },
      select: (selection) => set({ selection }),
      edit(change) {
        const candidate = change(get().candidate);
        const issues = specIssues(candidate);
        const parsed = issues.length === 0 ? AgentSpec.parse(candidate) : undefined;
        set({
          candidate,
          issues,
          save: issues.length === 0 ? "pending" : "invalid",
          ...(parsed ? { spec: parsed } : {}),
        });
        if (parsed) schedule();
      },
      replace({ rev, spec }) {
        if (timer !== undefined) timers.clearTimeout(timer);
        timer = undefined;
        set({ candidate: spec, spec, rev, issues: [], save: "saved" });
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
