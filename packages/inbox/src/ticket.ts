import type { TicketEventKind, TicketStatus } from "@wakeel/contracts";
import type { CycleState, OwnershipDraft } from "./cycle";

/**
 * Ticket rules (ADR-139 §2). A ticket about a conversation follows it: whoever takes, waits on or
 * resolves one does the same to the other, so the two can never say different things. Pure.
 */

export interface TicketState {
  status: TicketStatus;
  assigneeId: string | null;
}

export interface TicketStep {
  kind: TicketEventKind;
  toMemberId?: string | null;
}

export interface TicketChange {
  state: TicketState;
  /** What to write in the ticket's history, in order. Empty when nothing changed. */
  steps: TicketStep[];
}

/** What a change of the conversation does to its unsolved ticket. */
export function followConversation(
  ticket: TicketState,
  cycle: Pick<CycleState, "status">,
  change: OwnershipDraft | null,
): TicketChange {
  if (ticket.status === "solved") return { state: ticket, steps: [] };
  const state = { ...ticket };
  const steps: TicketStep[] = [];
  // Giving the chat back to the agent keeps the ticket with its person: they are still looking into it.
  const moves = change !== null && change.reason !== "resume_ai" && change.reason !== "opened";
  if (moves && change.toOwnerId !== state.assigneeId) {
    state.assigneeId = change.toOwnerId;
    steps.push({ kind: "assigned", toMemberId: change.toOwnerId });
  }
  if (cycle.status === "resolved") {
    state.status = "solved";
    steps.push({ kind: "solved" });
  } else if (cycle.status === "pending" && state.status !== "waiting") {
    state.status = "waiting";
    steps.push({ kind: "waiting" });
  } else if (cycle.status === "open" && state.status !== "open") {
    state.status = "open";
    steps.push({ kind: "open" });
  }
  return { state, steps };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, max: number) => {
  const chars = [...text];
  return chars.length <= max
    ? text
    : `${chars
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`;
};

/**
 * The subject of a ticket the agent opens: why it handed over, else what it wrote about it, else the
 * customer's last words. Cut by characters, so an Arabic letter is never split.
 */
export function ticketSubject(candidates: readonly (string | null | undefined)[], fallback: string): string {
  for (const text of candidates) {
    const line = oneLine(text ?? "");
    if (line) return cut(line, 160);
  }
  return cut(oneLine(fallback), 160) || "—";
}

export const ticketSummary = (text: string): string | null => cut(text.trim(), 1_000) || null;
