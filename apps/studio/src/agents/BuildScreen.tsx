import { BookOpenText, CircleNotch, type Icon, Plus, ShieldCheck, Sparkle } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import type { AgentSpec, ToolKind } from "@wakeel/contracts";
import { Banner, Button } from "@wakeel/ui";
import { type FormEvent, type ReactNode, useState } from "react";
import { ApiError } from "../api/client";
import { useKnowledgeBases } from "../api/knowledge";
import { useTableSchemas } from "../api/tables";
import { AppShell } from "../shell/AppShell";
import { Menu, MenuItem } from "../shell/Menu";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { partIcon, TOOL_ICONS } from "./agent-icons";
import { askArchitect } from "./api";
import { Breadcrumb } from "./Breadcrumb";
import { Inspector } from "./Inspector";
import { addKnowledge, addSubagent, newTableTool, newTool, type Selection, selectionId } from "./model";
import { useAgent } from "./store";

/**
 * Build (ADR-079 §3, ADR-080): the agent's outline on the start side (every part, grouped, each
 * group with its own Add), the agent as a graph in the middle with Ask AI floating over it, and the
 * selected part's settings on the end side. All three read the same draft, which saves itself.
 */
export function BuildScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const spec = useAgent((s) => s.spec);
  const selection = useAgent((s) => s.selection);
  const select = useAgent((s) => s.select);
  return (
    <AppShell
      title={<Breadcrumb workspaceId={workspaceId} page="Build" />}
      workspaceId={workspaceId}
      botId={botId}
      active="Build"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      panel={<Outline workspaceId={workspaceId} botId={botId} spec={spec} selection={selection} onSelect={select} />}
      inspector={<Inspector workspaceId={workspaceId} botId={botId} />}
    >
      <div className="flex h-full flex-col">
        <ConflictBanner />
        <IssuesBanner />
        <div className="relative min-h-0 flex-1">
          <AgentGraph spec={spec} selection={selection} onSelect={select} />
          <AskBar workspaceId={workspaceId} botId={botId} />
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

const addButton =
  "flex size-control-sm items-center justify-center rounded-md text-tertiary transition-colors hover:bg-subtle hover:text-primary";

function OutlineRow({
  icon: Glyph,
  label,
  detail,
  selected,
  approval,
  onClick,
}: {
  icon: Icon;
  label: string;
  detail?: string;
  selected: boolean;
  approval?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className="wk-outline-row">
      <Glyph className="size-icon-lg shrink-0" weight={selected ? "fill" : "regular"} aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col text-start">
        <span dir="auto" className="truncate">
          {label}
        </span>
        {detail ? <span className="truncate text-small font-normal text-tertiary">{detail}</span> : null}
      </span>
      {approval ? (
        <ShieldCheck className="size-icon shrink-0 text-cat-human" weight="fill" aria-label="Needs approval" />
      ) : null}
    </button>
  );
}

function Group({
  title,
  count,
  add,
  children,
  empty,
}: {
  title: string;
  count: number;
  add: ReactNode;
  children: ReactNode;
  empty: string;
}) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center gap-3 px-4 pb-1 pt-6">
        <h3 className="flex-1 text-small font-medium text-tertiary">
          {title} <span className="tabular-nums">{count}</span>
        </h3>
        {add}
      </div>
      {count === 0 ? <p className="px-4 py-2 text-small text-tertiary">{empty}</p> : children}
    </section>
  );
}

const TOOL_KIND_LABEL: Record<ToolKind, string> = {
  http: "HTTP request",
  table: "Table",
  code: "Code",
  mcp: "MCP server",
  handoff: "Hand over to a person",
};

/** Every part of the agent, grouped, selectable; each group adds its own kind of part. */
function Outline({
  workspaceId,
  botId,
  spec,
  selection,
  onSelect,
}: {
  workspaceId: string;
  botId: string;
  spec: AgentSpec;
  selection: Selection;
  onSelect: (s: Selection) => void;
}) {
  const navigate = useNavigate();
  const edit = useAgent((s) => s.edit);
  const kbs = useKnowledgeBases(workspaceId, botId);
  const tables = useTableSchemas(workspaceId, botId);
  const selected = selectionId(selection);
  const usedKbs = new Set(spec.knowledge.map((k) => k.kbId));
  const freeKbs = (kbs.data?.pages.flatMap((p) => p.data) ?? []).filter((kb) => !usedKbs.has(kb.id));

  const addTool = (kind: "http" | "code" | "handoff") => {
    const tool = newTool(spec, kind);
    edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
    onSelect({ kind: "tool", name: tool.name });
  };

  return (
    <aside aria-label="Agent outline" className="wk-outline">
      <div className="flex flex-col gap-1 border-b border-hairline px-6 py-5">
        <h2 className="text-body font-semibold text-primary">Outline</h2>
        <p className="text-small text-tertiary">Select a part to change it.</p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-6 pt-3">
        <OutlineRow
          icon={partIcon({ kind: "agent" }, spec)}
          label={spec.name}
          detail="Main agent"
          selected={selected === "agent"}
          onClick={() => onSelect({ kind: "agent" })}
        />

        <Group
          title="Specialists"
          count={spec.subagents.length}
          empty="None. Add one for a separate job, like refunds."
          add={
            <button
              type="button"
              className={addButton}
              aria-label="Add a specialist"
              title="Add a specialist"
              onClick={() => {
                const next = addSubagent(spec);
                edit(() => next);
                onSelect({ kind: "subagent", name: next.subagents?.at(-1)?.name ?? "specialist" });
              }}
            >
              <Plus className="size-icon" weight="bold" />
            </button>
          }
        >
          {spec.subagents.map((s) => (
            <OutlineRow
              key={s.name}
              icon={partIcon({ kind: "subagent", name: s.name }, spec)}
              label={s.name}
              detail={s.description}
              selected={selected === `subagent:${s.name}`}
              onClick={() => onSelect({ kind: "subagent", name: s.name })}
            />
          ))}
        </Group>

        <Group
          title="Tools"
          count={spec.tools.length}
          empty="None. Tools let the agent look things up or act."
          add={
            <Menu
              label="Add a tool"
              align="end"
              triggerClassName={addButton}
              trigger={<Plus className="size-icon" weight="bold" />}
            >
              {(close) => (
                <>
                  {(["http", "code", "handoff"] as const).map((kind) => {
                    const Glyph = TOOL_ICONS[kind];
                    return (
                      <MenuItem
                        key={kind}
                        icon={<Glyph />}
                        onSelect={() => {
                          close();
                          addTool(kind);
                        }}
                      >
                        {TOOL_KIND_LABEL[kind]}
                      </MenuItem>
                    );
                  })}
                  {(tables.data ?? []).map((t) => (
                    <MenuItem
                      key={t.id}
                      icon={<TOOL_ICONS.table />}
                      onSelect={() => {
                        close();
                        const tool = newTableTool(spec, t);
                        edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
                        onSelect({ kind: "tool", name: tool.name });
                      }}
                    >
                      <span dir="auto">Table: {t.name}</span>
                    </MenuItem>
                  ))}
                </>
              )}
            </Menu>
          }
        >
          {spec.tools.map((t) => (
            <OutlineRow
              key={t.name}
              icon={TOOL_ICONS[t.kind]}
              label={t.name}
              detail={TOOL_KIND_LABEL[t.kind]}
              approval={t.approval === "always"}
              selected={selected === `tool:${t.name}`}
              onClick={() => onSelect({ kind: "tool", name: t.name })}
            />
          ))}
        </Group>

        <Group
          title="Knowledge"
          count={spec.knowledge.length}
          empty="None. Add documents in Knowledge, then attach them here."
          add={
            <Menu
              label="Add knowledge"
              align="end"
              triggerClassName={addButton}
              trigger={<Plus className="size-icon" weight="bold" />}
            >
              {(close) => (
                <>
                  {freeKbs.map((kb) => (
                    <MenuItem
                      key={kb.id}
                      icon={<BookOpenText />}
                      onSelect={() => {
                        close();
                        const next = addKnowledge(spec, kb);
                        edit(() => next);
                        onSelect({ kind: "knowledge", name: next.knowledge?.at(-1)?.name ?? "" });
                      }}
                    >
                      <span dir="auto">{kb.name}</span>
                    </MenuItem>
                  ))}
                  <MenuItem
                    icon={<Plus />}
                    onSelect={() => {
                      close();
                      void navigate({ to: "/w/$workspaceId/b/$botId/knowledge", params: { workspaceId, botId } });
                    }}
                  >
                    {freeKbs.length === 0 ? "Add documents in Knowledge" : "Manage knowledge"}
                  </MenuItem>
                </>
              )}
            </Menu>
          }
        >
          {spec.knowledge.map((k) => (
            <OutlineRow
              key={k.name}
              icon={partIcon({ kind: "knowledge", name: k.name }, spec)}
              label={k.name}
              detail={k.autoRetrieve ? "Searched before every reply" : "Searched when needed"}
              selected={selected === `knowledge:${k.name}`}
              onClick={() => onSelect({ kind: "knowledge", name: k.name })}
            />
          ))}
        </Group>
      </div>
    </aside>
  );
}

type AskState =
  | { status: "idle" }
  | { status: "working"; text: string }
  | { status: "done"; notes: string }
  | {
      status: "failed";
      message: string;
    };

/**
 * Ask AI, floating over the graph: describe a change in plain words ("answer in Egyptian Arabic",
 * "add a specialist for refunds") and the Architect rewrites the draft and says what it did.
 */
function AskBar({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const rev = useAgent((s) => s.rev);
  const flush = useAgent((s) => s.flush);
  const replace = useAgent((s) => s.replace);
  const [text, setText] = useState("");
  const [state, setState] = useState<AskState>({ status: "idle" });
  const working = state.status === "working";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const description = text.trim();
    if (description.length < 10 || working) return;
    setState({ status: "working", text: description });
    setText("");
    try {
      await flush();
      const result = await askArchitect(workspaceId, botId, rev, description, "change");
      replace(result);
      setState({ status: "done", notes: result.notes || "Done. Review the changes in the graph." });
    } catch (error) {
      setState({
        status: "failed",
        message:
          error instanceof ApiError
            ? `${error.problem.title}. ${error.problem.fix}`
            : "The change could not be made. Try again.",
      });
    }
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-7 flex flex-col items-center gap-3 px-7">
      {state.status !== "idle" ? (
        <div
          role="status"
          className={`wk-ask-note pointer-events-auto ${state.status === "failed" ? "text-error" : "text-secondary"}`}
        >
          {state.status === "working" ? (
            <>
              <CircleNotch className="wk-spin size-icon shrink-0 text-accent" weight="bold" aria-hidden="true" />
              <span dir="auto" className="truncate">
                Rewriting the agent for “{state.text}”… 10 to 30 seconds
              </span>
            </>
          ) : (
            <span dir="auto">{state.status === "done" ? state.notes : state.message}</span>
          )}
          {state.status !== "working" ? (
            <button
              type="button"
              className="ms-auto shrink-0 text-small text-tertiary hover:text-primary"
              onClick={() => setState({ status: "idle" })}
            >
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
      <form onSubmit={(e) => void submit(e)} className="wk-ask-bar pointer-events-auto">
        <Sparkle className="size-icon-lg shrink-0 text-accent" weight="fill" aria-hidden="true" />
        <input
          aria-label="Ask AI for a change"
          value={text}
          onChange={(e) => setText(e.target.value)}
          dir="auto"
          disabled={working}
          placeholder="Ask AI to change the agent, e.g. “Answer in Egyptian Arabic and keep replies short”"
          className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
        />
        <Button variant="primary" size="compact" type="submit" disabled={working || text.trim().length < 10}>
          {working ? "Working…" : "Apply"}
        </Button>
      </form>
    </div>
  );
}
