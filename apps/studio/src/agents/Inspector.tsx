import type { ToolSpec } from "@wakeel/contracts/browser";
import { CATEGORY_CLASSES, type Category, PANES, paneStyle, ResizeHandle, SEGMENT_ITEM } from "@wakeel/ui";
import { Bot, Ellipsis, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type MessageKey, useT } from "../i18n";
import { Menu, MenuItem } from "../shell/Menu";
import { usePane } from "../shell/use-pane";
import { partIcon, TOOL_ICONS } from "./agent-icons";
import { TONES } from "./appearance";
import { AgentFields } from "./inspector/AgentFields";
import { ConversationFields } from "./inspector/ConversationFields";
import { KnowledgeFields } from "./inspector/KnowledgeFields";
import type { InspectorTab } from "./inspector/parts";
import { SubagentFields } from "./inspector/SubagentFields";
import { AlertFields, FollowUpFields } from "./inspector/TeamFields";
import { ToolFields } from "./inspector/ToolFields";
import { removeSelection, type Selection, selectionId, TOOL_LABEL_KEY } from "./model";
import { useAgent } from "./store";

export { AgentSettingsForm } from "./inspector/AgentSettingsForm";
export type { InspectorTab } from "./inspector/parts";

/**
 * The inspector (ADR-079 §3): edits the selected part of the agent. Every change goes through the
 * store, which validates the whole spec; a field shows the schema's message for its own path.
 */

/** The tabs a part has (ADR-089): the agent has Conversation, a tool with an input schema has Inputs. */
function tabsFor(selection: Selection, tool: ToolSpec | undefined): { id: InspectorTab; label: MessageKey }[] {
  const tabs: { id: InspectorTab; label: MessageKey }[] = [
    { id: "configuration", label: "inspector.tab.configuration" },
  ];
  if (selection.kind === "agent") tabs.push({ id: "conversation", label: "inspector.tab.conversation" });
  if (tool && (tool.kind === "http" || tool.kind === "code"))
    tabs.push({ id: "inputs", label: "inspector.tab.inputs" });
  return tabs;
}

/**
 * The docked inspector (ADR-089): the selected part's header with its ⋯ menu, its tabs, and its
 * fields. With nothing else selected it shows the main agent.
 */
export function Inspector({
  workspaceId,
  botId,
  onAddTool,
}: {
  workspaceId: string;
  botId: string;
  /** The Capabilities "Add" button: opens the components panel on Tools. */
  onAddTool?: () => void;
}) {
  const t = useT();
  const pane = usePane("build.inspector", PANES.inspector);
  const selection = useAgent((s) => s.selection);
  const candidate = useAgent((s) => s.candidate);
  const edit = useAgent((s) => s.edit);
  const select = useAgent((s) => s.select);
  const spec = useAgent((s) => s.spec);
  const [tabState, setTab] = useState<{ for: string; tab: InspectorTab }>({ for: "", tab: "configuration" });
  const id = selectionId(selection);
  // A newly selected part opens on Configuration.
  const tab = tabState.for === id ? tabState.tab : "configuration";

  const remove = (s: Selection) => {
    edit((c) => removeSelection(c as never, s));
    select({ kind: "agent" });
  };

  // A part added since the last valid save is only in the candidate; its kind still names it.
  const tool =
    selection.kind === "tool"
      ? (spec.tools.find((x) => x.name === selection.name) ??
        (candidate.tools?.find((x) => x.name === selection.name) as ToolSpec | undefined))
      : undefined;
  const tabs = tabsFor(selection, tool);

  let body: ReactNode;
  if (selection.kind === "agent")
    body =
      tab === "conversation" ? (
        <>
          <ConversationFields candidate={candidate} edit={edit} />
          <AlertFields workspaceId={workspaceId} candidate={candidate} edit={edit} />
          <FollowUpFields candidate={candidate} edit={edit} />
        </>
      ) : (
        <AgentFields
          workspaceId={workspaceId}
          candidate={candidate}
          edit={edit}
          {...(onAddTool ? { onAddTool } : {})}
        />
      );
  else if (selection.kind === "subagent") {
    const at = (candidate.subagents ?? []).findIndex((s) => s.name === selection.name);
    body =
      at < 0 ? null : (
        <SubagentFields
          index={at}
          candidate={candidate}
          edit={edit}
          onRename={(name) => select({ kind: "subagent", name })}
        />
      );
  } else if (selection.kind === "tool") {
    const at = (candidate.tools ?? []).findIndex((x) => x.name === selection.name);
    body =
      at < 0 ? null : (
        <ToolFields
          workspaceId={workspaceId}
          botId={botId}
          index={at}
          candidate={candidate}
          edit={edit}
          tab={tab}
          onRename={(name) => select({ kind: "tool", name })}
        />
      );
  } else {
    const at = (candidate.knowledge ?? []).findIndex((k) => k.name === selection.name);
    body =
      at < 0 ? null : (
        <KnowledgeFields
          workspaceId={workspaceId}
          botId={botId}
          index={at}
          candidate={candidate}
          edit={edit}
          onRename={(name) => select({ kind: "knowledge", name })}
        />
      );
  }

  const Glyph = tool ? TOOL_ICONS[tool.kind] : partIcon(selection, spec);
  const category: Category =
    selection.kind === "agent"
      ? "ai"
      : selection.kind === "subagent"
        ? "logic"
        : selection.kind === "knowledge"
          ? "trigger"
          : tool?.kind === "handoff"
            ? "human"
            : "tool";
  const kind = t(
    selection.kind === "agent"
      ? "inspector.kind.main"
      : selection.kind === "subagent"
        ? "inspector.kind.specialist"
        : selection.kind === "knowledge"
          ? "inspector.kind.knowledge"
          : tool
            ? TOOL_LABEL_KEY[tool.kind]
            : "inspector.kind.tool",
  );
  const title = selection.kind === "agent" ? spec.name : selection.name;

  return (
    <aside
      id="agent-inspector"
      aria-label={t("inspector.label")}
      className="wk-inspector"
      style={paneStyle(pane.size, pane.spec)}
    >
      <ResizeHandle
        edge="inline-start"
        size={pane.size}
        spec={pane.spec}
        label={t("inspector.resize")}
        controls="agent-inspector"
        onResize={pane.resize}
        onCommit={pane.commit}
      />
      <header className="wk-insp-hero">
        <svg className="wk-stat__shape" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
          <path d="M96 0V78C78 82 66 70 60 54C53 36 40 30 24 26C12 23 6 12 6 0Z" />
        </svg>
        <span
          className={`wk-node-tile wk-node-tile--lg ${
            selection.kind === "agent" && spec.appearance
              ? TONES[spec.appearance.color].tile
              : CATEGORY_CLASSES[category].tile
          }`}
          aria-hidden="true"
        >
          <Glyph className="size-icon-lg" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-title font-semibold text-primary">
            <bdi dir="auto">{title}</bdi>
          </h2>
          <span className="text-small text-tertiary">{kind}</span>
        </div>
        {selection.kind !== "agent" ? (
          <Menu
            label={t("inspector.actionsFor", { name: title })}
            align="end"
            triggerClassName="wk-icon-button"
            trigger={<Ellipsis className="size-icon-lg" aria-hidden="true" />}
          >
            {(close) => (
              <>
                <MenuItem
                  icon={<Bot />}
                  onSelect={() => {
                    close();
                    select({ kind: "agent" });
                  }}
                >
                  {t("inspector.backToMain")}
                </MenuItem>
                <MenuItem
                  icon={<Trash2 />}
                  tone="danger"
                  onSelect={() => {
                    close();
                    remove(selection);
                  }}
                >
                  {t("inspector.remove")}
                </MenuItem>
              </>
            )}
          </Menu>
        ) : null}
      </header>
      <div role="tablist" aria-label={t("inspector.tabs")} className="wk-segments wk-inspector-tabs">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={tab === x.id}
            className={SEGMENT_ITEM}
            onClick={() => setTab({ for: id, tab: x.id })}
          >
            {t(x.label)}
          </button>
        ))}
      </div>
      <div className="wk-insp-body wk-scroll">
        {body ?? <p className="p-7 text-body text-secondary">{t("inspector.missing")}</p>}
      </div>
    </aside>
  );
}
