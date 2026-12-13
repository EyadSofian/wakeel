import {
  ArrowArcLeft,
  ArrowArcRight,
  ArrowsIn,
  ArrowsOut,
  BookOpenText,
  CaretDown,
  CornersOut,
  Cursor,
  GearSix,
  Graph,
  HandGrabbing,
  Plus,
  Trash,
  Wrench,
  X,
} from "@phosphor-icons/react";
import { Banner, Button, CATEGORY_CLASSES, EmptyState, PANES, paneStyle, ResizeHandle } from "@wakeel/ui";
import { ReactFlowProvider, useReactFlow, useViewport } from "@xyflow/react";
import { type DragEvent, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type MessageKey, useLocale, useT } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { Menu, MenuItem } from "../shell/Menu";
import { usePane } from "../shell/use-pane";
import { type AddTab, ComponentsList, PART_DRAG_TYPE, useComponentChoices } from "./AddComponent";
import { AgentBreadcrumb } from "./AgentBreadcrumb";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { ArchitectPanel } from "./Architect";
import { partIcon } from "./agent-icons";
import { cardsPerRow, partsOf } from "./build-model";
import { AgentSettingsForm, Inspector } from "./Inspector";
import { removeSelection, type Selection, selectionId } from "./model";
import { useAgent } from "./store";
import { TestDock } from "./TestDock";
import { useTestChat } from "./test-chat";

/**
 * Build (ADR-089, Eyad's 2026-12-12 reference): the components panel and the Architect on the start
 * side, the canvas with its tabs, tool strip and minimap, the docked inspector, and the test dock
 * under them. Every zone reads the one agent store, so an edit anywhere shows everywhere, and the
 * dock's trace comes from the same run events as the Test page.
 */

type CanvasTab = "builder" | "knowledge" | "tools" | "settings";
type PanelTab = "components" | "architect";

const ZOOMS = [0.5, 0.75, 1, 1.25] as const;
/** Zoom levels read as whole percentages in the session's own digits and sign. */
const PERCENT: Intl.NumberFormatOptions = { style: "percent", maximumFractionDigits: 0 };
/**
 * Build shows the cards at full size (ADR-089, owner's review 2026-12-12): fitting never zooms out
 * past 90 %. What does not fit is reached by panning, and the main agent stays in view at the top.
 */
const MIN_FIT_ZOOM = 0.9;
/**
 * Room around the cards. The minimap sits in the top end corner, beside the main agent, where no
 * card ever is when the graph opens.
 */
const FIT_ROOM = { top: 32, side: 24, bottom: 32 } as const;

/**
 * Fits the agent into the canvas at 90–100 %. If it is taller or wider than that, it is centred
 * across and pinned to the top, so the main agent is the first thing seen.
 */
function useAgentFit(canvas: RefObject<HTMLDivElement | null>) {
  const flow = useReactFlow();
  // Where the last fit left the view, so a resize can tell whether the person has moved it since.
  const last = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const fit = useCallback(() => {
    const box = canvas.current?.getBoundingClientRect();
    const nodes = flow.getNodes();
    if (!box || box.width === 0 || nodes.length === 0) return;
    const bounds = flow.getNodesBounds(nodes);
    const roomW = box.width - FIT_ROOM.side * 2;
    const roomH = box.height - FIT_ROOM.top - FIT_ROOM.bottom;
    const zoom = Math.min(1, Math.max(MIN_FIT_ZOOM, Math.min(roomW / bounds.width, roomH / bounds.height)));
    const x = box.width / 2 - (bounds.x + bounds.width / 2) * zoom;
    const spare = roomH - bounds.height * zoom;
    const y = FIT_ROOM.top + Math.max(0, spare / 2) - bounds.y * zoom;
    last.current = { x, y, zoom };
    void flow.setViewport({ x, y, zoom });
  }, [canvas, flow]);
  /**
   * ADR-101: the canvas changed width (the column folding, a pane dragged). Fit again so the agent
   * stays centred, unless the person has panned or zoomed since the last fit: their view is kept.
   */
  const refit = useCallback(() => {
    const view = flow.getViewport();
    const prev = last.current;
    const untouched =
      prev === null ||
      (Math.abs(view.x - prev.x) < 1 && Math.abs(view.y - prev.y) < 1 && Math.abs(view.zoom - prev.zoom) < 0.001);
    if (untouched) fit();
  }, [flow, fit]);
  return { fit, refit };
}

/** A text field has the keyboard: undo there is the field's own. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function BuildScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  return (
    <ReactFlowProvider>
      <Build workspaceId={workspaceId} botId={botId} />
    </ReactFlowProvider>
  );
}

function Build({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useT();
  const spec = useAgent((s) => s.spec);
  const selection = useAgent((s) => s.selection);
  const select = useAgent((s) => s.select);
  const edit = useAgent((s) => s.edit);
  const undo = useAgent((s) => s.undo);
  const redo = useAgent((s) => s.redo);
  const chat = useTestChat(workspaceId, botId);
  const choices = useComponentChoices({ workspaceId, botId, spec });

  // ADR-089: at 1280 the canvas needs the room, so the panel starts closed there.
  const [panel, setPanel] = useState<PanelTab | null>(() =>
    typeof window !== "undefined" && window.innerWidth < 1440 ? null : "components",
  );
  const [addTab, setAddTab] = useState<AddTab>("all");
  const [tab, setTab] = useState<CanvasTab>("builder");
  const [pan, setPan] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [dropping, setDropping] = useState(false);
  // ADR-101: each zone keeps the size the person dragged it to. The two start panels keep their own.
  const componentsPane = usePane("build.components", PANES.components);
  const architectPane = usePane("build.architect", PANES.architect);
  const startPane = panel === "architect" ? architectPane : componentsPane;
  const dockPane = usePane("build.dock", PANES.dock);
  // Bumped when the Architect applies a change, so the graph plays its build sequence again.
  const [build, setBuild] = useState(0);
  const dock = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const { fit, refit } = useAgentFit(canvas);
  // How many cards a row holds at full size, from the canvas's width.
  const [perRow, setPerRow] = useState(3);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the canvas element is drawn again when the Builder tab comes back.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setPerRow(cardsPerRow(entry.contentRect.width, MIN_FIT_ZOOM));
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refit);
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [tab]);

  // Opening or closing a zone, a new row size or a part added or removed: fit the agent to the
  // room again so no card is left under the inspector. A pan the person made is kept until then.
  const parts = spec.subagents.length + spec.tools.length + spec.knowledge.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: refits when the room or the parts change, not on every render.
  useEffect(() => {
    const frame = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(frame);
  }, [panel === null, dockOpen, fullscreen, perRow, parts, tab, build, fit]);

  const openTest = useCallback(() => {
    setFullscreen(false);
    setDockOpen(true);
    // The dock may have just opened: focus its box once it is drawn.
    requestAnimationFrame(() => dock.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
  }, []);
  const remove = useCallback(
    (s: Selection) => {
      edit((c) => removeSelection(c as never, s));
      select({ kind: "agent" });
    },
    [edit, select],
  );
  const openAdd = useCallback((filter: AddTab) => {
    setAddTab(filter);
    setPanel("components");
    setFullscreen(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && fullscreen) setFullscreen(false);
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || typing(e.target)) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen, undo, redo]);

  const onDrop = (e: DragEvent) => {
    setDropping(false);
    const id = e.dataTransfer.getData(PART_DRAG_TYPE);
    const choice = choices.find((c) => c.id === id && !c.leaves);
    if (!choice) return;
    e.preventDefault();
    const s = choice.run();
    if (s) select(s);
  };

  const startPanel =
    panel === null || fullscreen ? null : (
      <aside
        id="build-start-panel"
        aria-label={panel === "components" ? t("build.panel.addComponent") : t("build.panel.architectLabel")}
        className={`wk-start-panel ${panel === "architect" ? "wk-start-panel--wide" : ""}`}
        style={paneStyle(startPane.size, startPane.spec)}
      >
        <ResizeHandle
          edge="inline-end"
          size={startPane.size}
          spec={startPane.spec}
          label={panel === "components" ? t("build.panel.resizeComponents") : t("build.panel.resizeArchitect")}
          controls="build-start-panel"
          onResize={startPane.resize}
          onCommit={startPane.commit}
          onCollapse={() => setPanel(null)}
        />
        <header className="flex items-center gap-3 ps-6 pe-4 pt-5 pb-4">
          <div role="tablist" aria-label={t("build.panel.label")} className="wk-panel-switch">
            <button
              type="button"
              role="tab"
              aria-selected={panel === "components"}
              onClick={() => setPanel("components")}
              className="wk-panel-switch-tab"
            >
              {t("build.panel.addComponent")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panel === "architect"}
              onClick={() => setPanel("architect")}
              className="wk-panel-switch-tab"
            >
              {t("build.panel.architect")}
            </button>
          </div>
          <span className="flex-1" />
          <button
            type="button"
            className="wk-icon-button"
            aria-label={t("build.panel.close")}
            title={t("build.close")}
            onClick={() => setPanel(null)}
          >
            <X className="size-icon-lg" aria-hidden="true" />
          </button>
        </header>
        {panel === "components" ? (
          <ComponentsList choices={choices} tab={addTab} onTab={setAddTab} onSelect={select} />
        ) : (
          <ArchitectPanel workspaceId={workspaceId} botId={botId} onApplied={() => setBuild((n) => n + 1)} />
        )}
      </aside>
    );

  return (
    <AppShell
      title={<AgentBreadcrumb workspaceId={workspaceId} />}
      workspaceId={workspaceId}
      botId={botId}
      active="Build"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} onTest={openTest} />}
      panel={startPanel}
      sidebar={!fullscreen}
    >
      <div className="wk-build">
        <div className="wk-build-top">
          <div className="wk-build-canvas">
            <CanvasBar
              tab={tab}
              onTab={setTab}
              onFit={fit}
              fullscreen={fullscreen}
              onFullscreen={() => setFullscreen((f) => !f)}
            />
            <ConflictBanner />
            <IssuesBanner />
            <div className="wk-build-stage relative min-h-0 flex-1">
              {tab === "builder" ? (
                // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for rows dragged from the panel; clicking a row adds it too.
                <div
                  ref={canvas}
                  className={`h-full ${dropping ? "wk-canvas-drop" : ""}`}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(PART_DRAG_TYPE)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                    setDropping(true);
                  }}
                  onDragLeave={() => setDropping(false)}
                  onDrop={onDrop}
                >
                  <AgentGraph
                    key={build}
                    spec={spec}
                    selection={selection}
                    onSelect={select}
                    onRemove={remove}
                    onRun={openTest}
                    active={chat.active}
                    used={chat.used}
                    minFitZoom={MIN_FIT_ZOOM}
                    perRow={perRow}
                    cascade
                    minimap
                    pan={pan}
                  >
                    <ToolStrip
                      onFit={fit}
                      pan={pan}
                      onPan={setPan}
                      onAdd={() => openAdd("all")}
                      onRemove={selection.kind === "agent" ? undefined : () => remove(selection)}
                    />
                  </AgentGraph>
                </div>
              ) : tab === "settings" ? (
                <div className="h-full overflow-y-auto">
                  <AgentSettingsForm botId={botId} />
                </div>
              ) : (
                <PartsList kind={tab} onAdd={() => openAdd(tab)} />
              )}
            </div>
            {/* The dock sits under the canvas only; the inspector keeps the full height (review, 2026-12-12). */}
            {fullscreen ? null : (
              <TestDock
                ref={dock}
                chat={chat}
                open={dockOpen}
                onToggle={() => setDockOpen((o) => !o)}
                pane={dockPane}
              />
            )}
          </div>
          {fullscreen ? null : <Inspector workspaceId={workspaceId} botId={botId} onAddTool={() => openAdd("tools")} />}
        </div>
      </div>
    </AppShell>
  );
}

/** The canvas's own bar (ADR-089): its tabs, then undo, redo, fit, zoom and fullscreen. */
function CanvasBar({
  tab,
  onTab,
  onFit,
  fullscreen,
  onFullscreen,
}: {
  onFit: () => void;
  tab: CanvasTab;
  onTab: (t: CanvasTab) => void;
  fullscreen: boolean;
  onFullscreen: () => void;
}) {
  const { t, formatNumber } = useLocale();
  const canUndo = useAgent((s) => s.canUndo);
  const canRedo = useAgent((s) => s.canRedo);
  const undo = useAgent((s) => s.undo);
  const redo = useAgent((s) => s.redo);
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const onCanvas = tab === "builder";
  const tabs: { id: CanvasTab; label: MessageKey; icon: ReactNode }[] = [
    { id: "builder", label: "build.tab.builder", icon: <Graph className="size-icon" aria-hidden="true" /> },
    { id: "knowledge", label: "build.tab.knowledge", icon: <BookOpenText className="size-icon" aria-hidden="true" /> },
    { id: "tools", label: "build.tab.tools", icon: <Wrench className="size-icon" aria-hidden="true" /> },
    { id: "settings", label: "build.tab.settings", icon: <GearSix className="size-icon" aria-hidden="true" /> },
  ];
  return (
    <div className="wk-canvas-bar">
      <div role="tablist" aria-label={t("build.tab.label")} className="wk-canvas-tabs">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-label={t(item.label)}
            onClick={() => onTab(item.id)}
            className="wk-canvas-tab"
          >
            {item.icon}
            <span className="wk-canvas-tab-label">{t(item.label)}</span>
          </button>
        ))}
      </div>
      <fieldset className="wk-canvas-group">
        <legend className="sr-only">{t("build.history")}</legend>
        <button
          type="button"
          className="wk-icon-button"
          aria-label={t("build.undo")}
          title={t("build.undoTitle")}
          disabled={!canUndo}
          onClick={undo}
        >
          <ArrowArcLeft className="wk-flip-rtl size-icon" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="wk-icon-button"
          aria-label={t("build.redo")}
          title={t("build.redoTitle")}
          disabled={!canRedo}
          onClick={redo}
        >
          <ArrowArcRight className="wk-flip-rtl size-icon" aria-hidden="true" />
        </button>
      </fieldset>
      <button
        type="button"
        className="wk-icon-button wk-canvas-boxed"
        aria-label={fullscreen ? t("build.fullscreen.leave") : t("build.fullscreen.enter")}
        title={fullscreen ? t("build.fullscreen.leaveTitle") : t("build.fullscreen.enter")}
        aria-pressed={fullscreen}
        onClick={onFullscreen}
      >
        {fullscreen ? (
          <ArrowsIn className="size-icon" aria-hidden="true" />
        ) : (
          <ArrowsOut className="size-icon" aria-hidden="true" />
        )}
      </button>
      <Menu
        label={t("build.zoom")}
        align="end"
        triggerClassName="wk-zoom-trigger"
        trigger={
          <>
            <span className="tabular-nums">{onCanvas ? formatNumber(Math.round(zoom * 100) / 100, PERCENT) : "—"}</span>
            <CaretDown className="size-icon text-tertiary" aria-hidden="true" />
          </>
        }
      >
        {(close) => (
          <>
            {ZOOMS.map((z) => (
              <MenuItem
                key={z}
                onSelect={() => {
                  close();
                  if (onCanvas) void flow.zoomTo(z);
                }}
              >
                {formatNumber(z, PERCENT)}
              </MenuItem>
            ))}
            <MenuItem
              icon={<CornersOut />}
              onSelect={() => {
                close();
                if (onCanvas) onFit();
              }}
            >
              {t("build.fit")}
            </MenuItem>
          </>
        )}
      </Menu>
    </div>
  );
}

/** The vertical tools on the canvas's start side (ADR-089): select, pan, fit, add and remove. */
function ToolStrip({
  onFit,
  pan,
  onPan,
  onAdd,
  onRemove,
}: {
  onFit: () => void;
  pan: boolean;
  onPan: (pan: boolean) => void;
  onAdd: () => void;
  onRemove: (() => void) | undefined;
}) {
  const t = useT();
  return (
    <div className="wk-tool-strip" role="toolbar" aria-label={t("build.strip.label")} aria-orientation="vertical">
      <button
        type="button"
        className="wk-strip-button"
        aria-pressed={!pan}
        aria-label={t("build.strip.select")}
        title={t("build.strip.select")}
        onClick={() => onPan(false)}
      >
        <Cursor className="size-icon-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="wk-strip-button"
        aria-pressed={pan}
        aria-label={t("build.strip.pan")}
        title={t("build.strip.panTitle")}
        onClick={() => onPan(true)}
      >
        <HandGrabbing className="size-icon-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="wk-strip-button"
        aria-label={t("build.fit")}
        title={t("build.fit")}
        onClick={onFit}
      >
        <CornersOut className="size-icon-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="wk-strip-button"
        aria-label={t("build.panel.addComponent")}
        title={t("build.panel.addComponent")}
        onClick={onAdd}
      >
        <Plus className="size-icon-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="wk-strip-button"
        aria-label={t("build.strip.remove")}
        title={onRemove ? t("build.strip.remove") : t("build.strip.removeHint")}
        disabled={!onRemove}
        onClick={onRemove}
      >
        <Trash className="size-icon-lg" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The canvas's Knowledge and Tools tabs: the same parts as a list, each opening the inspector. */
function PartsList({ kind, onAdd }: { kind: "knowledge" | "tools"; onAdd: () => void }) {
  const spec = useAgent((s) => s.spec);
  const selection = useAgent((s) => s.selection);
  const select = useAgent((s) => s.select);
  const t = useT();
  const parts = partsOf(spec, kind);
  const tools = kind === "tools";
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-chat-column flex-col gap-5 px-7 py-7">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <h2 className="text-title font-semibold text-primary">
              {tools ? t("build.tab.tools") : t("build.tab.knowledge")}
            </h2>
            <p className="text-small text-secondary">
              {tools ? t("build.parts.toolsDetail") : t("build.parts.knowledgeDetail")}
            </p>
          </div>
          <Button icon={<Plus className="size-icon" weight="bold" />} onClick={onAdd}>
            {tools ? t("build.parts.addTool") : t("build.parts.addKnowledge")}
          </Button>
        </div>
        {parts.length === 0 ? (
          <EmptyState
            title={tools ? t("build.parts.noTools") : t("build.parts.noKnowledge")}
            detail={tools ? t("build.parts.noToolsDetail") : t("build.parts.noKnowledgeDetail")}
          />
        ) : (
          <ul className="wk-parts-table">
            {parts.map((p) => {
              const Glyph = partIcon(p.selection, spec);
              const on = selectionId(selection) === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="wk-parts-table-row"
                    aria-current={on ? "true" : undefined}
                    onClick={() => select(p.selection)}
                  >
                    <span className={`wk-node-tile ${CATEGORY_CLASSES[p.category].tile}`} aria-hidden="true">
                      <Glyph className="size-icon-lg" weight="duotone" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span dir="auto" className="truncate text-body font-semibold text-primary">
                        {p.title}
                      </span>
                      <span dir="auto" className="truncate text-small text-tertiary">
                        {p.detail}
                      </span>
                    </span>
                    <span className="shrink-0 text-small text-secondary">{t(p.kindLabelKey)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Problems that keep the draft from saving; the field itself is highlighted in the inspector. */
function IssuesBanner() {
  const t = useT();
  const issues = useAgent((s) => s.issues);
  if (issues.length === 0) return null;
  return (
    <div className="px-6 pt-5">
      <Banner tone="warning" title={t("build.issues.title", { count: issues.length })}>
        <span dir="auto">{issues[0]?.message}</span>
      </Banner>
    </div>
  );
}
