import type { AgentSpec, AgentSpecInput, ModelSummary } from "@wakeel/contracts/browser";
import { unavailableReason } from "../routes/settings/models/ModelPicker";
import { type GraphNode, specToGraph } from "./model";

/**
 * Pure helpers for the Build screen of ADR-089: the save line in the top bar, the inspector's
 * Capabilities and Model list, and the canvas's Knowledge and Tools tabs.
 */

/** The top bar's save line, from when the last save finished. */
export function savedAgo(savedAt: number | undefined, now: number): string {
  if (savedAt === undefined) return "Saved";
  const minutes = Math.floor(Math.max(0, now - savedAt) / 60_000);
  if (minutes < 1) return "Saved just now";
  if (minutes < 60) return `Saved ${minutes} min ago`;
  return `Saved ${Math.floor(minutes / 60)} h ago`;
}

export interface Capabilities {
  /** Knowledge searched with the user's message before the first model call (`autoRetrieve`). */
  searchFirst: "on" | "off" | "unavailable";
  knowledgeCount: number;
  toolCount: number;
  /** The runtime always keeps the conversation (a checkpoint per conversation); there is no switch. */
  memory: "always";
}

export function capabilities(spec: AgentSpecInput): Capabilities {
  const knowledge = spec.knowledge ?? [];
  return {
    searchFirst: knowledge.length === 0 ? "unavailable" : knowledge.some((k) => k.autoRetrieve) ? "on" : "off",
    knowledgeCount: knowledge.length,
    toolCount: (spec.tools ?? []).length,
    memory: "always",
  };
}

/** Searches every knowledge base before answering, or none. */
export function setSearchFirst(spec: AgentSpecInput, on: boolean): AgentSpecInput {
  return { ...spec, knowledge: (spec.knowledge ?? []).map((k) => ({ ...k, autoRetrieve: on })) };
}

/**
 * The chat models the inspector lists (ADR-088): only those the plan includes, with the ones the
 * platform cannot serve right now disabled. The chosen model stays listed even if it left the
 * plan, so the select can show it with the reason.
 */
export function planModels(
  models: readonly ModelSummary[],
  chosen: string,
): { model: ModelSummary; disabled: string | undefined }[] {
  return models
    .filter((m) => m.kind === "chat" && (m.inPlan || m.id === chosen))
    .map((model) => ({ model, disabled: unavailableReason(model) }));
}

/** The agent's tools or knowledge, as the canvas's list tabs show them. */
export function partsOf(spec: AgentSpec, kind: "tools" | "knowledge"): GraphNode[] {
  const prefix = kind === "tools" ? "tool:" : "knowledge:";
  return specToGraph(spec).nodes.filter((n) => n.id.startsWith(prefix));
}

/** The compact card's width plus the gap between cards, and the drop from one row to the next (ADR-089). */
export const NODE_STEP = 272;
const ROW_DROP = 124;

/**
 * Where the cards go on Build's canvas (ADR-089): the main agent on top, its parts in centred rows
 * of `perRow` under it (three by default; Build passes what its width holds at full size), so the
 * trunk lines stay short and orthogonal. Positions are card centres on x and tops on y.
 */
export function rowLayout(
  parts: number,
  perRow = 3,
): { main: { x: number; y: number }; parts: { x: number; y: number }[] } {
  const PER_ROW = Math.max(1, perRow);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < parts; i++) {
    const row = Math.floor(i / PER_ROW);
    const inRow = Math.min(PER_ROW, parts - row * PER_ROW);
    const col = i % PER_ROW;
    out.push({ x: (col - (inRow - 1) / 2) * NODE_STEP, y: ROW_DROP * (row + 1) });
  }
  return { main: { x: 0, y: 0 }, parts: out };
}

/** How many cards a row holds on a canvas `width` px wide at `zoom`: two at least, three at most. */
export function cardsPerRow(width: number, zoom: number): number {
  return Math.min(3, Math.max(2, Math.floor((width - 48) / (NODE_STEP * zoom))));
}
