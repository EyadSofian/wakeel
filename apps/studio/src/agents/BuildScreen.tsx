import type { AgentSpec } from "@wakeel/contracts";
import { Banner, Button, Textarea } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { useKnowledgeBases } from "../api/knowledge";
import { useTableSchemas } from "../api/tables";
import { AppShell } from "../shell/AppShell";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { askArchitect } from "./api";
import { Inspector } from "./Inspector";
import { addKnowledge, addSubagent, newTableTool, newTool } from "./model";
import { useAgent } from "./store";

/**
 * Build (ADR-079 §3): ask for a change in plain words on the start side, see the agent as a graph in
 * the middle, and edit the selected part on the end side. The graph and the inspector both read
 * the same draft, which saves itself.
 */
export function BuildScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const spec = useAgent((s) => s.spec);
  const selection = useAgent((s) => s.selection);
  const select = useAgent((s) => s.select);
  const name = useAgent((s) => s.spec.name);
  return (
    <AppShell
      title={<span dir="auto">{name}</span>}
      workspaceId={workspaceId}
      botId={botId}
      active="Build"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      panel={<AskPanel workspaceId={workspaceId} botId={botId} />}
      inspector={<Inspector workspaceId={workspaceId} botId={botId} />}
    >
      <div className="flex h-full flex-col">
        <ConflictBanner />
        <IssuesBanner />
        <div className="relative min-h-0 flex-1">
          <AgentGraph spec={spec} selection={selection} onSelect={select} />
          <div className="absolute end-6 top-6">
            <AddMenu workspaceId={workspaceId} botId={botId} spec={spec} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function IssuesBanner() {
  const issues = useAgent((s) => s.issues);
  if (issues.length === 0) return null;
  return (
    <div className="px-6 pt-6">
      <Banner
        tone="warning"
        title={
          issues.length === 1
            ? "One field needs attention before the draft saves"
            : `${issues.length} fields need attention before the draft saves`
        }
      >
        {issues[0]?.message}
      </Banner>
    </div>
  );
}

/** What to add to the agent. Knowledge bases and tables come from this agent's own lists. */
function AddMenu({ workspaceId, botId, spec }: { workspaceId: string; botId: string; spec: AgentSpec }) {
  const [open, setOpen] = useState(false);
  const edit = useAgent((s) => s.edit);
  const select = useAgent((s) => s.select);
  const kbs = useKnowledgeBases(workspaceId, botId);
  const tables = useTableSchemas(workspaceId, botId);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const used = new Set(spec.knowledge.map((k) => k.kbId));
  const freeKbs = (kbs.data?.pages.flatMap((p) => p.data) ?? []).filter((kb) => !used.has(kb.id));
  const run = (f: () => void) => {
    f();
    setOpen(false);
  };
  const item = "flex w-full items-center rounded-sm px-4 py-3 text-start text-body text-primary hover:bg-subtle";

  return (
    <div ref={ref} className="relative">
      <Button
        variant="primary"
        icon={<Plus className="size-icon" strokeWidth={1.75} />}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        Add
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute end-0 top-full z-10 mt-3 flex w-picker flex-col gap-1 rounded-md border border-hairline bg-surface p-2 shadow-pop"
        >
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() =>
              run(() => {
                edit(() => addSubagent(spec));
                select({ kind: "subagent", name: addSubagent(spec).subagents?.at(-1)?.name ?? "specialist" });
              })
            }
          >
            Specialist
          </button>
          {(["http", "code", "handoff"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              role="menuitem"
              className={item}
              onClick={() =>
                run(() => {
                  const tool = newTool(spec, kind);
                  edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
                  select({ kind: "tool", name: tool.name });
                })
              }
            >
              {kind === "http" ? "HTTP tool" : kind === "code" ? "Code tool" : "Hand over to a person"}
            </button>
          ))}
          {(tables.data ?? []).map((t) => (
            <button
              key={t.id}
              type="button"
              role="menuitem"
              className={item}
              onClick={() =>
                run(() => {
                  const tool = newTableTool(spec, t);
                  edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
                  select({ kind: "tool", name: tool.name });
                })
              }
            >
              <span dir="auto">Table: {t.name}</span>
            </button>
          ))}
          {freeKbs.map((kb) => (
            <button
              key={kb.id}
              type="button"
              role="menuitem"
              className={item}
              onClick={() =>
                run(() => {
                  const next = addKnowledge(spec, kb);
                  edit(() => next);
                  select({ kind: "knowledge", name: next.knowledge?.at(-1)?.name ?? "" });
                })
              }
            >
              <span dir="auto">Knowledge: {kb.name}</span>
            </button>
          ))}
          {freeKbs.length === 0 ? (
            <p className="px-4 py-3 text-small text-tertiary">New knowledge bases are added in Knowledge.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface Turn {
  key: number;
  text: string;
  status: "working" | "done" | { error: string };
  notes?: string;
}

/**
 * Ask the Architect for a change in plain words ("make it answer in Egyptian Arabic", "add a
 * specialist for refunds"). It rewrites the draft and says what it did; every change can be
 * reviewed in the graph and undone by asking again or editing the fields.
 */
function AskPanel({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const rev = useAgent((s) => s.rev);
  const flush = useAgent((s) => s.flush);
  const replace = useAgent((s) => s.replace);
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const working = turns.some((t) => t.status === "working");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const description = text.trim();
    if (description.length < 10 || working) return;
    const key = Date.now();
    setTurns((t) => [...t, { key, text: description, status: "working" }]);
    setText("");
    try {
      await flush();
      const result = await askArchitect(workspaceId, botId, rev, description, "change");
      replace(result);
      setTurns((t) => t.map((x) => (x.key === key ? { ...x, status: "done", notes: result.notes } : x)));
    } catch (error) {
      const message =
        error instanceof ApiError
          ? `${error.problem.title}. ${error.problem.fix}`
          : "The change could not be made. Try again.";
      setTurns((t) => t.map((x) => (x.key === key ? { ...x, status: { error: message } } : x)));
    }
  };

  return (
    <aside aria-label="Ask AI" className="flex w-resource-panel shrink-0 flex-col border-e border-hairline bg-surface">
      <div className="flex flex-col gap-2 border-b border-hairline px-6 py-5">
        <h2 className="text-body font-semibold text-primary">Ask for a change</h2>
        <p className="text-small text-secondary">
          Describe what the agent should do differently. It rewrites the draft and tells you what changed.
        </p>
      </div>
      <ol className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        {turns.length === 0 ? (
          <li className="text-small text-tertiary">
            For example: “Answer in Egyptian Arabic and keep replies under four lines.”
          </li>
        ) : null}
        {turns.map((t) => (
          <li key={t.key} className="flex flex-col gap-3">
            <p dir="auto" className="self-end rounded-md bg-accent-subtle px-4 py-3 text-body text-primary">
              {t.text}
            </p>
            {t.status === "working" ? (
              <p role="status" className="text-small text-secondary">
                Rewriting the agent… this takes 10 to 30 seconds.
              </p>
            ) : t.status === "done" ? (
              <p dir="auto" className="text-small text-secondary">
                {t.notes || "Done. Review the changes in the graph."}
              </p>
            ) : (
              <p className="text-small text-error">{t.status.error}</p>
            )}
          </li>
        ))}
      </ol>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3 border-t border-hairline px-6 py-5">
        <Textarea
          aria-label="Describe the change"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          dir="auto"
          placeholder="Describe the change…"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(e as unknown as FormEvent);
          }}
        />
        <Button variant="primary" type="submit" disabled={working || text.trim().length < 10}>
          {working ? "Working…" : "Apply change"}
        </Button>
      </form>
    </aside>
  );
}
