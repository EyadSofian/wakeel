import { useReactFlow, useViewport } from "@xyflow/react";
import {
  BookOpenText,
  ChevronDown,
  Maximize,
  Maximize2,
  Minimize2,
  Redo2,
  Settings,
  Undo2,
  Waypoints,
  Wrench,
} from "lucide-react";
import type { ReactNode } from "react";
import { type MessageKey, useLocale } from "../../i18n";
import { Menu, MenuItem } from "../../shell/Menu";
import { useAgent } from "../store";

export type CanvasTab = "builder" | "knowledge" | "tools" | "settings";

const ZOOMS = [0.5, 0.75, 1, 1.25] as const;
/** Zoom levels read as whole percentages in the session's own digits and sign. */
const PERCENT: Intl.NumberFormatOptions = { style: "percent", maximumFractionDigits: 0 };

/** The canvas's own bar (ADR-089): its tabs, then undo, redo, fit, zoom and fullscreen. */
export function CanvasBar({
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
    { id: "builder", label: "build.tab.builder", icon: <Waypoints className="size-icon" aria-hidden="true" /> },
    { id: "knowledge", label: "build.tab.knowledge", icon: <BookOpenText className="size-icon" aria-hidden="true" /> },
    { id: "tools", label: "build.tab.tools", icon: <Wrench className="size-icon" aria-hidden="true" /> },
    { id: "settings", label: "build.tab.settings", icon: <Settings className="size-icon" aria-hidden="true" /> },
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
          <Undo2 className="wk-flip-rtl size-icon" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="wk-icon-button"
          aria-label={t("build.redo")}
          title={t("build.redoTitle")}
          disabled={!canRedo}
          onClick={redo}
        >
          <Redo2 className="wk-flip-rtl size-icon" aria-hidden="true" />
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
          <Minimize2 className="size-icon" aria-hidden="true" />
        ) : (
          <Maximize2 className="size-icon" aria-hidden="true" />
        )}
      </button>
      <Menu
        label={t("build.zoom")}
        align="end"
        triggerClassName="wk-zoom-trigger"
        trigger={
          <>
            <span className="tabular-nums">{onCanvas ? formatNumber(Math.round(zoom * 100) / 100, PERCENT) : "—"}</span>
            <ChevronDown className="size-icon text-tertiary" aria-hidden="true" />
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
              icon={<Maximize />}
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
