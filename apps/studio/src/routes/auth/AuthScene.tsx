import { BookOpenText, Headset, MagnifyingGlass, Robot, Table } from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { useT } from "../../i18n";

/**
 * ADR-094 brand panel: a working agent, drawn from the Studio's own parts (Eyad, 2026-12-13: "remove
 * the photos and put an effect or animation there"). A customer asks, the agent searches its
 * knowledge (the wire to Knowledge draws and the card lights), the answer streams in, and the source
 * it used appears under it; then the loop starts again. One CSS timeline (`--auth-scene-loop`), no
 * script. Illustrative: it shows no figure the product did not produce. With reduced motion the
 * scene rests on its last frame. Hidden from assistive technology: it carries no information the
 * page does not say in words.
 */
export function AuthScene() {
  const t = useT();
  return (
    <div className="wk-scene" aria-hidden="true">
      <svg
        className="wk-scene__wires"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        {/* The Build canvas's step lines: one trunk from the agent, one branch to each part. */}
        <path className="wk-scene__wire" d="M60,50 H63 M63,20 V80 M63,20 H66 M63,50 H66 M63,80 H66" />
        <path className="wk-scene__wire wk-scene__wire--kb" d="M60,50 H63 V20 H66" pathLength={1} />
      </svg>

      <div className="wk-scene__node wk-scene__node--kb" style={{ "--wk-row": 0 } as CSSProperties}>
        <span className="wk-scene__node-tile">
          <BookOpenText weight="duotone" />
        </span>
        <span className="wk-scene__node-text">
          <span className="wk-scene__node-title">{t("auth.scene.knowledge")}</span>
          <span className="wk-scene__node-kind">help_center</span>
        </span>
      </div>
      <div className="wk-scene__node" style={{ "--wk-row": 1 } as CSSProperties}>
        <span className="wk-scene__node-tile">
          <Table weight="duotone" />
        </span>
        <span className="wk-scene__node-text">
          <span className="wk-scene__node-title">{t("auth.scene.orders")}</span>
          <span className="wk-scene__node-kind">{t("auth.scene.table")}</span>
        </span>
      </div>
      <div className="wk-scene__node" style={{ "--wk-row": 2 } as CSSProperties}>
        <span className="wk-scene__node-tile">
          <Headset weight="duotone" />
        </span>
        <span className="wk-scene__node-text">
          <span className="wk-scene__node-title">{t("auth.scene.handoff")}</span>
          <span className="wk-scene__node-kind">{t("auth.scene.team")}</span>
        </span>
      </div>

      <div className="wk-scene__agent">
        <div className="wk-scene__agent-head">
          <span className="wk-scene__agent-tile">
            <Robot weight="duotone" />
          </span>
          <span className="wk-scene__agent-name" dir="auto">
            {t("auth.scene.agent")}
          </span>
          <span className="wk-scene__live">{t("auth.scene.live")}</span>
        </div>
        <div className="wk-scene__chat">
          <p className="wk-scene__bubble wk-scene__bubble--user" dir="auto">
            {t("auth.scene.question")}
          </p>
          <span className="wk-scene__typing">
            <i />
            <i />
            <i />
          </span>
          <p className="wk-scene__bubble wk-scene__bubble--agent" dir="auto">
            <span className="wk-scene__reveal">{t("auth.scene.answer")}</span>
          </p>
          <span className="wk-scene__source">
            <MagnifyingGlass weight="bold" />
            <span dir="auto">{t("auth.scene.source")}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
