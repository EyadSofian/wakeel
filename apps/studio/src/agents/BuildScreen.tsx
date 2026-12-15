import { Banner, PANES, paneStyle, ResizeHandle } from "@wakeel/ui";
import { ReactFlowProvider } from "@xyflow/react";
import { X } from "lucide-react";
import { type DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { usePane } from "../shell/use-pane";
import { type AddTab, ComponentsList, PART_DRAG_TYPE, useComponentChoices } from "./AddComponent";
import { AgentBreadcrumb } from "./AgentBreadcrumb";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { ArchitectPanel } from "./Architect";
import { CanvasBar, type CanvasTab } from "./build/CanvasBar";
import { PartsList } from "./build/PartsList";
import { ToolStrip } from "./build/ToolStrip";
import { MIN_FIT_ZOOM, useAgentFit, useCardSizes } from "./build/use-agent-fit";
import { cardsPerRow } from "./build-model";
import { AgentSettingsForm, Inspector } from "./Inspector";
import { removeSelection, type Selection } from "./model";
import { useAgent } from "./store";
import { TestDock } from "./TestDock";
import { useTestChat } from "./test-chat";

/**
 * Build (ADR-089, Eyad's 2026-12-12 reference): the components panel and the Architect on the start
 * side, the canvas with its tabs, tool strip and minimap, the docked inspector, and the test dock
 * under them. Every zone reads the one agent store, so an edit anywhere shows everywhere, and the
 * dock's trace comes from the same run events as the Test page.
 */

type PanelTab = "components" | "architect";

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
  // The cards' sizes are known only after they render; the fit waits for them, then runs.
  const sizes = useCardSizes();
  const measured = sizes !== null;
  const { fit, refit } = useAgentFit(canvas, measured);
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
  }, [panel === null, dockOpen, fullscreen, perRow, parts, tab, build, fit, measured]);

  // A card measured again (its font arrived, its text wrapped differently): fit again, keeping a
  // view the person has moved.
  useEffect(() => {
    if (sizes === null) return;
    const frame = requestAnimationFrame(refit);
    return () => cancelAnimationFrame(frame);
  }, [sizes, refit]);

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
                    fitsItself={false}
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
