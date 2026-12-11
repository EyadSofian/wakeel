import { type Icon, Plus, ShieldCheck } from "@phosphor-icons/react";
import type { AgentSpec, ToolKind } from "@wakeel/contracts";
import { Banner, CATEGORY_CLASSES, type Category } from "@wakeel/ui";
import { type ReactNode, useState } from "react";
import { AppShell } from "../shell/AppShell";
import { AddComponentDialog, type AddTab } from "./AddComponent";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { ArchitectBar } from "./Architect";
import { partIcon } from "./agent-icons";
import { Breadcrumb } from "./Breadcrumb";
import { Inspector } from "./Inspector";
import { type Selection, selectionId, TOOL_CATEGORY } from "./model";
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
  const [adding, setAdding] = useState<AddTab | null>(null);
  return (
    <AppShell
      title={<Breadcrumb workspaceId={workspaceId} page="Build" />}
      workspaceId={workspaceId}
      botId={botId}
      active="Build"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      panel={<Outline spec={spec} selection={selection} onSelect={select} onAdd={setAdding} />}
      inspector={<Inspector workspaceId={workspaceId} botId={botId} />}
    >
      <div className="flex h-full flex-col">
        <ConflictBanner />
        <IssuesBanner />
        <div className="relative min-h-0 flex-1">
          <AgentGraph spec={spec} selection={selection} onSelect={select} onAdd={() => setAdding("all")} />
          <ArchitectBar workspaceId={workspaceId} botId={botId} />
        </div>
      </div>
      <AddComponentDialog
        workspaceId={workspaceId}
        botId={botId}
        spec={spec}
        open={adding !== null}
        tab={adding ?? "all"}
        onTab={setAdding}
        onClose={() => setAdding(null)}
        onSelect={select}
      />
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
  dot,
  label,
  detail,
  selected,
  approval,
  onClick,
}: {
  icon?: Icon;
  /** A child part shows its category colour as a dot (owner's mockup) instead of an icon. */
  dot?: Category;
  label: string;
  detail?: string;
  selected: boolean;
  approval?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className="wk-outline-row">
      {Glyph ? (
        <Glyph className="size-icon-lg shrink-0" weight={selected ? "fill" : "regular"} aria-hidden="true" />
      ) : (
        <span className={`wk-outline-dot ${CATEGORY_CLASSES[dot ?? "logic"].dot}`} aria-hidden="true" />
      )}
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

/** Every part of the agent, grouped, selectable; each group's + opens Add component on its kind. */
function Outline({
  spec,
  selection,
  onSelect,
  onAdd,
}: {
  spec: AgentSpec;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onAdd: (tab: AddTab) => void;
}) {
  const selected = selectionId(selection);
  const add = (tab: AddTab, label: string) => (
    <button type="button" className={addButton} aria-label={label} title={label} onClick={() => onAdd(tab)}>
      <Plus className="size-icon" weight="bold" />
    </button>
  );

  return (
    <aside aria-label="Agent outline" className="wk-outline">
      <div className="flex flex-col gap-1 border-b border-hairline px-6 py-5">
        <h2 className="text-body font-semibold text-primary">Agent outline</h2>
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
          add={add("agents", "Add a specialist")}
        >
          {spec.subagents.map((s) => (
            <OutlineRow
              key={s.name}
              dot="logic"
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
          add={add("tools", "Add a tool")}
        >
          {spec.tools.map((t) => (
            <OutlineRow
              key={t.name}
              dot={TOOL_CATEGORY[t.kind]}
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
          add={add("knowledge", "Add knowledge")}
        >
          {spec.knowledge.map((k) => (
            <OutlineRow
              key={k.name}
              dot="trigger"
              label={k.name}
              detail={k.autoRetrieve ? "Searched before every reply" : "Searched when needed"}
              selected={selected === `knowledge:${k.name}`}
              onClick={() => onSelect({ kind: "knowledge", name: k.name })}
            />
          ))}
        </Group>
      </div>
      <div className="border-t border-hairline p-4">
        <button type="button" className="wk-outline-add" onClick={() => onAdd("all")}>
          <Plus className="size-icon" weight="bold" aria-hidden="true" />
          Add component
        </button>
      </div>
    </aside>
  );
}
