import { BookOpenText, type Icon, MagnifyingGlass, Plus, UsersThree } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import type { AgentSpec } from "@wakeel/contracts";
import { Button, CATEGORY_CLASSES, type Category, Dialog, SegmentedControl } from "@wakeel/ui";
import { useMemo, useState } from "react";
import { useKnowledgeBases } from "../api/knowledge";
import { useTableSchemas } from "../api/tables";
import { TOOL_ICONS } from "./agent-icons";
import { addKnowledge, addSubagent, newTableTool, newTool, type Selection } from "./model";
import { useAgent } from "./store";

export type AddTab = "all" | "agents" | "tools" | "knowledge";

interface Choice {
  id: string;
  group: Exclude<AddTab, "all">;
  icon: Icon;
  category: Category;
  label: string;
  detail: string;
  /** Adds the part and returns what to select, or leaves the screen. */
  run: () => Selection | undefined;
}

const GROUP_TITLE: Record<Choice["group"], string> = {
  agents: "Agents",
  tools: "Tools",
  knowledge: "Knowledge",
};

/**
 * Add component (owner's mockup, 2026-12-11): one place to add any part of the agent. Search, a
 * tab per kind, and the choices grouped, each with its tile and an Add button. Adding selects the
 * new part so its settings open on the end side.
 */
export function AddComponentDialog({
  workspaceId,
  botId,
  spec,
  open,
  tab,
  onTab,
  onClose,
  onSelect,
}: {
  workspaceId: string;
  botId: string;
  spec: AgentSpec;
  open: boolean;
  tab: AddTab;
  onTab: (tab: AddTab) => void;
  onClose: () => void;
  onSelect: (s: Selection) => void;
}) {
  const navigate = useNavigate();
  const edit = useAgent((s) => s.edit);
  const kbs = useKnowledgeBases(workspaceId, botId);
  const tables = useTableSchemas(workspaceId, botId);
  const [query, setQuery] = useState("");

  const choices = useMemo<Choice[]>(() => {
    const usedKbs = new Set(spec.knowledge.map((k) => k.kbId));
    const freeKbs = (kbs.data?.pages.flatMap((p) => p.data) ?? []).filter((kb) => !usedKbs.has(kb.id));
    const addTool = (kind: "http" | "code" | "handoff") => () => {
      const tool = newTool(spec, kind);
      edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
      return { kind: "tool", name: tool.name } as Selection;
    };
    return [
      {
        id: "specialist",
        group: "agents",
        icon: UsersThree,
        category: "logic",
        label: "Specialist agent",
        detail: "A second agent the main one hands a separate job to, like refunds.",
        run: () => {
          const next = addSubagent(spec);
          edit(() => next);
          return { kind: "subagent", name: next.subagents?.at(-1)?.name ?? "specialist" };
        },
      },
      {
        id: "http",
        group: "tools",
        icon: TOOL_ICONS.http,
        category: "tool",
        label: "HTTP request",
        detail: "Call your API to look something up or make a change.",
        run: addTool("http"),
      },
      {
        id: "code",
        group: "tools",
        icon: TOOL_ICONS.code,
        category: "tool",
        label: "Code",
        detail: "A small function that computes a value, run in the sandbox.",
        run: addTool("code"),
      },
      ...(tables.data ?? []).map(
        (t): Choice => ({
          id: `table:${t.id}`,
          group: "tools",
          icon: TOOL_ICONS.table,
          category: "tool",
          label: `Table: ${t.name}`,
          detail: "Read rows from one of your tables.",
          run: () => {
            const tool = newTableTool(spec, t);
            edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
            return { kind: "tool", name: tool.name };
          },
        }),
      ),
      {
        id: "handoff",
        group: "tools",
        icon: TOOL_ICONS.handoff,
        category: "human",
        label: "Human handoff",
        detail: "Pass the conversation to a person on your team.",
        run: addTool("handoff"),
      },
      ...freeKbs.map(
        (kb): Choice => ({
          id: `kb:${kb.id}`,
          group: "knowledge",
          icon: BookOpenText,
          category: "trigger",
          label: kb.name,
          detail: "Search these documents before answering.",
          run: () => {
            const next = addKnowledge(spec, kb);
            edit(() => next);
            return { kind: "knowledge", name: next.knowledge?.at(-1)?.name ?? "" };
          },
        }),
      ),
      {
        id: "documents",
        group: "knowledge",
        icon: Plus,
        category: "trigger",
        label: freeKbs.length === 0 ? "Add documents" : "Manage knowledge",
        detail: "Upload files or add a website in Knowledge, then attach it here.",
        run: () => {
          void navigate({ to: "/w/$workspaceId/b/$botId/knowledge", params: { workspaceId, botId } });
          return undefined;
        },
      },
    ];
  }, [spec, kbs.data, tables.data, edit, navigate, workspaceId, botId]);

  const q = query.trim().toLowerCase();
  const shown = choices.filter(
    (c) =>
      (tab === "all" || c.group === tab) &&
      (q === "" || c.label.toLowerCase().includes(q) || c.detail.toLowerCase().includes(q)),
  );
  const groups = (["agents", "tools", "knowledge"] as const).filter((g) => shown.some((c) => c.group === g));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setQuery("");
          onClose();
        }
      }}
      title="Add component"
      description="Add a specialist, a tool or knowledge to this agent."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <label className="wk-add-search">
          <MagnifyingGlass className="size-icon shrink-0 text-tertiary" aria-hidden="true" />
          <input
            aria-label="Search components"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            dir="auto"
            placeholder="Search"
            className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
          />
        </label>
        <SegmentedControl<AddTab>
          label="Kind"
          value={tab}
          onChange={onTab}
          options={[
            { value: "all", label: "All" },
            { value: "agents", label: "Agents" },
            { value: "tools", label: "Tools" },
            { value: "knowledge", label: "Knowledge" },
          ]}
        />
        <div className="wk-add-list">
          {groups.length === 0 ? (
            <p className="px-2 py-6 text-small text-tertiary">Nothing matches “{query}”. Try another word.</p>
          ) : null}
          {groups.map((g) => (
            <section key={g} className="flex flex-col gap-1">
              <h3 className="px-2 pb-1 pt-3 text-small font-medium text-tertiary">{GROUP_TITLE[g]}</h3>
              {shown
                .filter((c) => c.group === g)
                .map((c) => {
                  const Glyph = c.icon;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="wk-add-row"
                      onClick={() => {
                        const s = c.run();
                        setQuery("");
                        onClose();
                        if (s) onSelect(s);
                      }}
                    >
                      <span className={`wk-node-tile ${CATEGORY_CLASSES[c.category].tile}`} aria-hidden="true">
                        <Glyph className="size-icon" weight="duotone" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col text-start">
                        <span dir="auto" className="truncate text-body font-medium text-primary">
                          {c.label}
                        </span>
                        <span className="truncate text-small text-tertiary">{c.detail}</span>
                      </span>
                      <Plus className="size-icon shrink-0 text-tertiary" weight="bold" aria-hidden="true" />
                    </button>
                  );
                })}
            </section>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
