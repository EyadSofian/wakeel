import { Grab, Maximize, MousePointer2, Plus, Trash2 } from "lucide-react";
import { useT } from "../../i18n";

/** The vertical tools on the canvas's start side (ADR-089): select, pan, fit, add and remove. */
export function ToolStrip({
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
        <MousePointer2 className="size-icon-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="wk-strip-button"
        aria-pressed={pan}
        aria-label={t("build.strip.pan")}
        title={t("build.strip.panTitle")}
        onClick={() => onPan(true)}
      >
        <Grab className="size-icon-lg" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="wk-strip-button"
        aria-label={t("build.fit")}
        title={t("build.fit")}
        onClick={onFit}
      >
        <Maximize className="size-icon-lg" aria-hidden="true" />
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
        <Trash2 className="size-icon-lg" aria-hidden="true" />
      </button>
    </div>
  );
}
