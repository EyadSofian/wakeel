import { ChatsCircle, Globe, Robot, WarningCircle } from "@phosphor-icons/react";
import { chartGeometry } from "@wakeel/ui";
import type { CSSProperties, ReactNode } from "react";
import { type MessageKey, useT } from "../../i18n";

/**
 * ADR-095 brand panel: the Studio as it looks once you are in (Eyad, 2026-12-13 reference: "a real
 * product screenshot with a floating card on it"). A dashboard card from the workspace home with its
 * week, chart and agents, built from the same tokens as the real home, and one floating card: on
 * sign-in a live reply, on sign-up the website being read. Sample data of the review workspace,
 * never a claim about the visitor. Cards float in one after another, the floating card bobs; with
 * reduced motion everything rests in place. Hidden from assistive technology: the page says in
 * words everything it shows.
 */
const WEEK = [28, 34, 25, 47, 52, 39, 31];
const INTEGRATIONS = ["WhatsApp", "Chatwoot", "Salla", "Zid", "Odoo", "HubSpot"];

function order(i: number): CSSProperties {
  return { "--wk-order": i } as CSSProperties;
}

export function AuthShowcase({ panel }: { panel: "sign-in" | "sign-up" }) {
  const t = useT();
  const { line, area } = chartGeometry(WEEK, { inset: 2, headroom: 10, floor: 6 });
  const stats: { icon: ReactNode; value: string; key: MessageKey; tone: "ink" | "accent" | "neutral" }[] = [
    { icon: <ChatsCircle weight="duotone" />, value: "256", key: "auth.show.messages", tone: "ink" },
    { icon: <Robot weight="duotone" />, value: "2", key: "auth.show.live", tone: "accent" },
    { icon: <WarningCircle weight="duotone" />, value: "1", key: "auth.show.errors", tone: "neutral" },
  ];
  return (
    <div className="wk-show" aria-hidden="true">
      <div className="wk-show__dash" style={order(0)}>
        <div className="wk-show__dash-head">
          <span className="wk-show__dash-title">{t("auth.show.title")}</span>
          <span className="wk-show__chip">{t("auth.show.week")}</span>
        </div>
        <div className="wk-show__stats">
          {stats.map((s, i) => (
            <div key={s.key} className="wk-show__stat" style={order(i + 1)}>
              <span className={`wk-type-tile wk-type-tile--${s.tone} wk-type-tile--sm`}>{s.icon}</span>
              <span className="wk-show__stat-value">{s.value}</span>
              <span className="wk-show__stat-caption" dir="auto">
                {t(s.key)}
              </span>
            </div>
          ))}
        </div>
        <svg className="wk-show__chart" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="wk-show__chart-area" d={area} />
          <path className="wk-show__chart-line" d={line} vectorEffect="non-scaling-stroke" />
        </svg>
        <ul className="wk-show__agents">
          <li style={order(4)}>
            <span className="wk-show__agent-tile">
              <Robot weight="duotone" />
            </span>
            <span className="wk-show__agent-name" dir="auto">
              {t("auth.scene.agent")}
            </span>
            <span className="wk-show__badge wk-show__badge--live">{t("auth.scene.live")}</span>
          </li>
          <li style={order(5)}>
            <span className="wk-show__agent-tile wk-show__agent-tile--quiet">
              <Robot weight="duotone" />
            </span>
            <span className="wk-show__agent-name" dir="auto">
              {t("auth.show.hrAgent")}
            </span>
            <span className="wk-show__badge">{t("auth.show.draft")}</span>
          </li>
        </ul>
      </div>

      {panel === "sign-in" ? (
        <div className="wk-show__float" style={order(3)}>
          <div className="wk-show__float-head">
            <span className="wk-show__agent-tile">
              <Robot weight="duotone" />
            </span>
            <span dir="auto">{t("auth.scene.agent")}</span>
          </div>
          <p className="wk-show__bubble wk-show__bubble--user" dir="auto">
            {t("auth.scene.question")}
          </p>
          <p className="wk-show__bubble wk-show__bubble--agent" dir="auto">
            {t("auth.scene.answer")}
          </p>
        </div>
      ) : (
        <div className="wk-show__float" style={order(3)}>
          <div className="wk-show__float-head">
            <span className="wk-show__agent-tile">
              <Globe weight="duotone" />
            </span>
            <span dir="auto">{t("auth.show.reading")}</span>
          </div>
          <div className="wk-show__count">
            <span className="wk-show__count-value" />
            <span dir="auto">{t("auth.show.pagesRead")}</span>
          </div>
          <span className="wk-show__progress">
            <span className="wk-show__progress-fill" />
          </span>
        </div>
      )}

      <div className="wk-show__logos" style={order(6)}>
        <span className="wk-show__logos-label" dir="auto">
          {t("auth.show.connects")}
        </span>
        <ul>
          {INTEGRATIONS.map((name) => (
            <li key={name} lang="en" dir="ltr">
              {name}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
