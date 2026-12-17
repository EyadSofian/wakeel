import { useNavigate } from "@tanstack/react-router";
import type { AgentSpec } from "@wakeel/contracts/browser";
import { CATEGORY_CLASSES, type Category, Count, Kbd, TypeTile } from "@wakeel/ui";
import {
  ArrowUpRight,
  BookOpenText,
  ChevronDown,
  GripVertical,
  type LucideIcon,
  Plus,
  Search,
  Users,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useKnowledgeBases } from "../api/knowledge";
import { useTableSchemas } from "../api/tables";
import { type MessageKey, useT } from "../i18n";
import { TOOL_ICONS } from "./agent-icons";
import { addKnowledge, addSubagent, newMcpTool, newTableTool, newTool, type Selection } from "./model";
import { useAgent } from "./store";

export type AddTab = "all" | "agents" | "tools" | "knowledge" | "library" | "developer";

export interface Choice {
  id: string;
  group: Exclude<AddTab, "all" | "library" | "developer">;
  icon: LucideIcon;
  category: Category;
  label: string;
  detail: string;
  /** What the part needs before it works, in the builder's words (ADR-086). */
  needs: string;
  /** Opens another page instead of adding a part. */
  leaves?: boolean;
  /** Adds the part and returns what to select, or leaves the screen. */
  run: () => Selection | undefined;
}

const GROUP_TITLE: Record<Choice["group"], MessageKey> = {
  agents: "inspector.add.group.agents",
  tools: "inspector.add.group.tools",
  knowledge: "inspector.add.group.knowledge",
};

/** The search shortcut as the keyboard shows it: the same in every locale. */
const SEARCH_KEYS = "⌘K";

/** The drag payload's type when a row is dragged onto the canvas (ADR-089). */
export const PART_DRAG_TYPE = "application/x-wakeelk-part";

/**
 * Every part the agent can have (ADR-086 catalogue, ADR-089 panel): a specialist, the tools, each
 * knowledge base in the workspace not yet attached, and the pages to create what is missing. Running
 * a choice adds the part through the store and returns what to select.
 */
export function useComponentChoices({
  workspaceId,
  botId,
  spec,
}: {
  workspaceId: string;
  botId: string;
  spec: AgentSpec;
}): Choice[] {
  const t = useT();
  const navigate = useNavigate();
  const edit = useAgent((s) => s.edit);
  const kbs = useKnowledgeBases(workspaceId, botId);
  const tables = useTableSchemas(workspaceId, botId);

  return useMemo<Choice[]>(() => {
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
        icon: Users,
        category: "logic",
        label: t("inspector.add.specialist.label"),
        detail: t("inspector.add.specialist.detail"),
        needs: t("inspector.add.specialist.needs"),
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
        label: t("inspector.add.http.label"),
        detail: t("inspector.add.http.detail"),
        needs: t("inspector.add.http.needs"),
        run: addTool("http"),
      },
      {
        id: "mcp",
        group: "tools",
        icon: TOOL_ICONS.mcp,
        category: "tool",
        label: t("inspector.add.mcp.label"),
        detail: t("inspector.add.mcp.detail"),
        needs: t("inspector.add.mcp.needs"),
        run: () => {
          const tool = newMcpTool(spec);
          edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
          return { kind: "tool", name: tool.name } as Selection;
        },
      },
      {
        id: "code",
        group: "tools",
        icon: TOOL_ICONS.code,
        category: "tool",
        label: t("inspector.add.code.label"),
        detail: t("inspector.add.code.detail"),
        needs: t("inspector.add.code.needs"),
        run: addTool("code"),
      },
      ...(tables.data ?? []).map(
        (table): Choice => ({
          id: `table:${table.id}`,
          group: "tools",
          icon: TOOL_ICONS.table,
          category: "tool",
          label: t("inspector.add.table.label", { name: table.name }),
          detail: t("inspector.add.table.detail"),
          needs: t("inspector.add.table.needs"),
          run: () => {
            const tool = newTableTool(spec, table);
            edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
            return { kind: "tool", name: tool.name };
          },
        }),
      ),
      ...((tables.data ?? []).length === 0
        ? [
            {
              id: "tables",
              group: "tools",
              icon: TOOL_ICONS.table,
              category: "tool",
              label: t("inspector.add.tables.label"),
              detail: t("inspector.add.tables.detail"),
              needs: t("inspector.add.tables.needs"),
              leaves: true,
              run: () => {
                void navigate({ to: "/w/$workspaceId/b/$botId/tables", params: { workspaceId, botId } });
                return undefined;
              },
            } satisfies Choice,
          ]
        : []),
      {
        id: "handoff",
        group: "tools",
        icon: TOOL_ICONS.handoff,
        category: "human",
        label: t("inspector.add.handoff.label"),
        detail: t("inspector.add.handoff.detail"),
        needs: t("inspector.add.handoff.needs"),
        run: addTool("handoff"),
      },
      ...freeKbs.map(
        (kb): Choice => ({
          id: `kb:${kb.id}`,
          group: "knowledge",
          icon: BookOpenText,
          category: "trigger",
          label: kb.name,
          detail: t("inspector.add.kb.detail"),
          needs: t("inspector.add.kb.needs"),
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
        label: freeKbs.length === 0 ? t("inspector.add.documents.add") : t("inspector.add.documents.manage"),
        detail: t("inspector.add.documents.detail"),
        needs: t("inspector.add.documents.needs"),
        leaves: true,
        run: () => {
          void navigate({ to: "/w/$workspaceId/b/$botId/knowledge", params: { workspaceId, botId } });
          return undefined;
        },
      },
    ];
  }, [spec, kbs.data, tables.data, edit, navigate, workspaceId, botId, t]);
}

/**
 * The Components panel (ADR-089): search with a ⌘K hint, a chip per kind, sections that fold, and
 * one row per part with its tile, one line about it and a drag handle. Click adds the part; a row
 * dragged onto the canvas adds it too. The ADR-086 "Needs" line is the row's tooltip.
 */
export function ComponentsList({
  choices,
  tab,
  onTab: setTab,
  onSelect,
  workspacePanel,
}: {
  choices: Choice[];
  /** The chip that is on; Build sets it when the inspector asks for a tool. */
  tab: AddTab;
  onTab: (tab: AddTab) => void;
  onSelect: (s: Selection) => void;
  workspacePanel?: React.ReactNode;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        panel.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The query sits inside the sentence in its own isolate, wherever the locale puts it.
  const noMatch = t("inspector.add.noMatch").split("{query}");
  const q = query.trim().toLowerCase();
  const workspaceTab = tab === "library" || tab === "developer";
  const shown = choices.filter(
    (c) =>
      (tab === "all" || c.group === tab) &&
      (q === "" || c.label.toLowerCase().includes(q) || c.detail.toLowerCase().includes(q)),
  );
  const groups = (["agents", "knowledge", "tools"] as const).filter((g) => shown.some((c) => c.group === g));
  const toggle = (g: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });

  return (
    <div ref={panel} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-5 px-6 pb-5">
        {!workspaceTab ? (
          <label className="wk-add-search">
            <Search className="size-icon shrink-0 text-tertiary" aria-hidden="true" />
            <input
              type="search"
              aria-label={t("inspector.add.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              dir="auto"
              placeholder={t("inspector.add.searchPlaceholder")}
              className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
            />
            <Kbd>{SEARCH_KEYS}</Kbd>
          </label>
        ) : null}
        <fieldset className="wk-kind-chips">
          <legend className="sr-only">{t("inspector.add.kind")}</legend>
          {(
            [
              ["all", "inspector.add.all"],
              ["agents", "inspector.add.group.agents"],
              ["tools", "inspector.add.group.tools"],
              ["knowledge", "inspector.add.group.knowledge"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              className="wk-kind-chip"
              onClick={() => setTab(value)}
            >
              {t(label)}
            </button>
          ))}
        </fieldset>
        <fieldset className="wk-kind-chips">
          <legend className="sr-only">{t("cards.workspace")}</legend>
          <button
            type="button"
            className="wk-kind-chip"
            aria-pressed={tab === "library"}
            onClick={() => setTab("library")}
          >
            {t("cards.library")}
          </button>
          <button
            type="button"
            className="wk-kind-chip"
            aria-pressed={tab === "developer"}
            onClick={() => setTab("developer")}
          >
            {t("cards.developer")}
          </button>
        </fieldset>
      </div>
      {workspaceTab ? (
        workspacePanel
      ) : (
        <div className="wk-parts-list">
          {groups.length === 0 ? (
            <p className="px-6 py-6 text-small text-tertiary">
              {noMatch[0]}
              <bdi dir="auto">{query}</bdi>
              {noMatch[1]}
            </p>
          ) : null}
          {groups.map((g) => {
            const open = !folded.has(g);
            const GroupIcon = GROUP_ICON[g];
            return (
              <section key={g} className="flex flex-col">
                <h3>
                  <button type="button" className="wk-parts-group" aria-expanded={open} onClick={() => toggle(g)}>
                    <TypeTile icon={<GroupIcon />} tone="ink" size="sm" />
                    <span className="flex-1 text-start">{t(GROUP_TITLE[g])}</span>
                    <Count>{shown.filter((c) => c.group === g).length}</Count>
                    <ChevronDown
                      className={`size-icon text-tertiary transition-transform ${open ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                {open ? (
                  <ul className="flex flex-col gap-2 pb-4">
                    {shown
                      .filter((c) => c.group === g)
                      .map((c) => {
                        const Glyph = c.icon;
                        return (
                          <li key={c.id}>
                            <button
                              type="button"
                              className="wk-part-row"
                              data-category={c.category}
                              title={t("inspector.add.needs", { needs: c.needs })}
                              draggable={!c.leaves}
                              onDragStart={(e) => {
                                e.dataTransfer.setData(PART_DRAG_TYPE, c.id);
                                e.dataTransfer.effectAllowed = "copy";
                              }}
                              onClick={() => {
                                const s = c.run();
                                if (s) onSelect(s);
                              }}
                            >
                              <svg
                                className="wk-part-row__shape"
                                viewBox="0 0 96 96"
                                aria-hidden="true"
                                focusable="false"
                              >
                                <path d="M96 0V78C78 82 66 70 60 54C53 36 40 30 24 26C12 23 6 12 6 0Z" />
                              </svg>
                              <span className={`wk-node-tile ${CATEGORY_CLASSES[c.category].tile}`} aria-hidden="true">
                                <Glyph className="size-icon-lg" />
                              </span>
                              <span className="flex min-w-0 flex-1 flex-col">
                                <span dir="auto" className="truncate text-body font-semibold text-primary">
                                  {c.label}
                                </span>
                                <span dir="auto" className="line-clamp-2 text-small text-tertiary">
                                  {c.detail}
                                </span>
                              </span>
                              {c.leaves ? (
                                <ArrowUpRight
                                  className="wk-flip-rtl size-icon shrink-0 text-tertiary"
                                  aria-label={t("inspector.add.leaves")}
                                />
                              ) : (
                                <GripVertical className="wk-part-handle size-icon-lg shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

const GROUP_ICON: Record<Choice["group"], LucideIcon> = {
  agents: Users,
  tools: Wrench,
  knowledge: BookOpenText,
};
