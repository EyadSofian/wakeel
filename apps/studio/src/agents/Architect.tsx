import {
  BookOpenText,
  Check,
  CircleNotch,
  GearSix,
  type Icon,
  Plus,
  Sparkle,
  TextAlignLeft,
  UsersThree,
  Wrench,
} from "@phosphor-icons/react";
import type { AgentSpec } from "@wakeel/contracts";
import { Button, CATEGORY_CLASSES, type Category } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { ApiError } from "../api/client";
import { askArchitect } from "./api";
import { type ChangePart, mergeProposal, type ProposedChange, proposedChanges } from "./proposal";
import { useAgent } from "./store";

type ArchitectState =
  | { status: "idle" }
  | { status: "working"; text: string }
  | { status: "note"; text: string; note: string; failed: boolean }
  | {
      status: "review";
      text: string;
      notes: string;
      before: AgentSpec;
      after: AgentSpec;
      changes: ProposedChange[];
      kept: ReadonlySet<string>;
    };

const PART: Record<ChangePart, { icon: Icon; category: Category }> = {
  subagent: { icon: UsersThree, category: "logic" },
  tool: { icon: Wrench, category: "tool" },
  knowledge: { icon: BookOpenText, category: "trigger" },
  instructions: { icon: TextAlignLeft, category: "ai" },
  settings: { icon: GearSix, category: "ai" },
};

const CHANGE_LABEL = { added: "New", changed: "Changed", removed: "Removed" } as const;

/**
 * Wakeelk Architect over the graph (ADR-079 §3; owner's mockup, 2026-12-11). Describe a change in
 * plain words; the Architect rewrites the draft, and the panel lists what it proposes, part by part.
 * Everything is kept by default; leave a part out and Apply saves the draft without it, or Undo
 * all puts the agent back as it was.
 */
export function ArchitectBar({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const rev = useAgent((s) => s.rev);
  const spec = useAgent((s) => s.spec);
  const flush = useAgent((s) => s.flush);
  const replace = useAgent((s) => s.replace);
  const edit = useAgent((s) => s.edit);
  const [text, setText] = useState("");
  const [state, setState] = useState<ArchitectState>({ status: "idle" });
  const working = state.status === "working";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const description = text.trim();
    if (description.length < 10 || working) return;
    setState({ status: "working", text: description });
    setText("");
    try {
      await flush();
      const before = spec;
      const result = await askArchitect(workspaceId, botId, rev, description, "change");
      replace(result);
      const changes = proposedChanges(before, result.spec);
      setState(
        changes.length === 0
          ? { status: "note", text: description, note: result.notes || "Nothing needed to change.", failed: false }
          : {
              status: "review",
              text: description,
              notes: result.notes,
              before,
              after: result.spec,
              changes,
              kept: new Set(changes.map((c) => c.id)),
            },
      );
    } catch (error) {
      setState({
        status: "note",
        text: description,
        failed: true,
        note:
          error instanceof ApiError
            ? `${error.problem.title}. ${error.problem.fix}`
            : "The change could not be made. Try again.",
      });
    }
  };

  const toggle = (id: string) =>
    setState((s) => {
      if (s.status !== "review") return s;
      const kept = new Set(s.kept);
      if (kept.has(id)) kept.delete(id);
      else kept.add(id);
      return { ...s, kept };
    });

  const apply = () => {
    if (state.status !== "review") return;
    // Everything kept: the Architect already saved it.
    if (state.kept.size < state.changes.length) edit(() => mergeProposal(state.before, state.after, state.kept));
    setState({ status: "idle" });
  };
  const undo = () => {
    if (state.status !== "review") return;
    edit(() => state.before);
    setState({ status: "idle" });
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-7 flex flex-col items-center gap-3 px-7">
      {state.status !== "idle" ? (
        <section aria-label="Wakeelk Architect" className="wk-architect pointer-events-auto">
          <header className="flex items-center gap-3">
            <Sparkle className="size-icon shrink-0 text-accent" weight="fill" aria-hidden="true" />
            <h2 className="flex-1 text-body font-semibold text-primary">Wakeelk Architect</h2>
            {state.status !== "working" ? (
              <button
                type="button"
                className="text-small text-tertiary hover:text-primary"
                onClick={state.status === "review" ? apply : () => setState({ status: "idle" })}
              >
                {state.status === "review" ? "Close" : "Dismiss"}
              </button>
            ) : null}
          </header>
          <p dir="auto" className="wk-architect-ask">
            {state.text}
          </p>
          {state.status === "working" ? (
            <p role="status" className="flex items-center gap-3 text-small text-secondary">
              <CircleNotch className="wk-spin size-icon shrink-0 text-accent" weight="bold" aria-hidden="true" />
              Working out the changes… 10 to 30 seconds
            </p>
          ) : null}
          {state.status === "note" ? (
            <p role="status" dir="auto" className={`text-small ${state.failed ? "text-error" : "text-secondary"}`}>
              {state.note}
            </p>
          ) : null}
          {state.status === "review" ? (
            <>
              {state.notes ? (
                <p dir="auto" className="text-small text-secondary">
                  {state.notes}
                </p>
              ) : null}
              <h3 className="text-small font-medium text-tertiary">Proposed changes to your agent</h3>
              <ul className="wk-architect-list">
                {state.changes.map((c) => {
                  const { icon: Glyph, category } = PART[c.part];
                  const kept = state.kept.has(c.id);
                  return (
                    <li key={c.id} className="wk-architect-row">
                      <span className={`wk-node-tile ${CATEGORY_CLASSES[category].tile}`} aria-hidden="true">
                        <Glyph className="size-icon" weight="duotone" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-center gap-2">
                          <span dir="auto" className="truncate text-body font-medium text-primary">
                            {c.title}
                          </span>
                          <span className="wk-node-chip">{CHANGE_LABEL[c.change]}</span>
                        </span>
                        <span dir="auto" className="line-clamp-2 text-small text-tertiary">
                          {c.detail}
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-pressed={kept}
                        aria-label={`${kept ? "Leave out" : "Keep"} ${c.title}`}
                        className="wk-architect-keep"
                        onClick={() => toggle(c.id)}
                      >
                        {kept ? (
                          <Check className="size-icon-sm" weight="bold" aria-hidden="true" />
                        ) : (
                          <Plus className="size-icon-sm" weight="bold" aria-hidden="true" />
                        )}
                        {kept ? "Kept" : "Add"}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex justify-end gap-3">
                <Button variant="secondary" size="compact" onClick={undo}>
                  Undo all
                </Button>
                <Button variant="primary" size="compact" onClick={apply}>
                  Apply changes
                </Button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      <form onSubmit={(e) => void submit(e)} className="wk-ask-bar pointer-events-auto">
        <Sparkle className="size-icon-lg shrink-0 text-accent" weight="fill" aria-hidden="true" />
        <input
          aria-label="Ask AI for a change"
          value={text}
          onChange={(e) => setText(e.target.value)}
          dir="auto"
          disabled={working}
          placeholder="Ask AI to modify your agent, e.g. “Add a specialist for refunds”"
          className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
        />
        <Button variant="primary" size="compact" type="submit" disabled={working || text.trim().length < 10}>
          {working ? "Working…" : "Send"}
        </Button>
      </form>
    </div>
  );
}
