import { CheckCircle, CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { MotionScope, useMotionTokens } from "@wakeel/ui";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../i18n";
import { type Activity, READY_NOTICE_MS } from "./ingest";

/**
 * The bot's ingestion in one floating line (ADR-082). While sources are read it shows the real
 * counters; when the last one settles it turns into "Knowledge ready" for a few seconds and folds
 * away. It never appears for knowledge that was already settled when the screen opened.
 */
export function IngestActivity({ activity: a }: { activity: Activity | undefined }) {
  const tokens = useMotionTokens();
  const { t, formatNumber: n } = useLocale();
  const wasWorking = useRef(false);
  const [notice, setNotice] = useState(false);

  const settled = a?.settled;
  // Keyed on the settled flag, not the counters: a poll that brings new numbers must not restart
  // or cancel the notice's timer.
  useEffect(() => {
    if (settled === undefined) return;
    if (!settled) {
      wasWorking.current = true;
      setNotice(false);
      return;
    }
    if (!wasWorking.current) return;
    wasWorking.current = false;
    setNotice(true);
    const timer = setTimeout(() => setNotice(false), READY_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [settled]);

  const show = a !== undefined && (!a.settled || notice);
  return (
    <MotionScope>
      <div className="wk-activity-dock" aria-live="polite">
        <AnimatePresence>
          {show ? (
            <m.div
              key="activity"
              layout={!tokens.reduced}
              initial={tokens.reduced ? false : { opacity: 0, y: tokens.liquid.rise, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={tokens.reduced ? { opacity: 0 } : { opacity: 0, y: tokens.liquid.rise, scale: 0.96 }}
              transition={tokens.liquid.expressive}
              className={`wk-activity wk-glass-panel ${a.settled ? "" : "wk-processing wk-glow"}`}
              role="status"
            >
              {!a.settled ? (
                <>
                  <CircleNotch className="wk-spin size-icon text-accent-text" weight="bold" aria-hidden="true" />
                  <span className="font-medium text-primary">
                    {t("knowledge.activity.reading", { count: a.working })}
                  </span>
                  {a.documents > 0 ? (
                    <span className="tabular-nums text-secondary">
                      {t("knowledge.activity.progress", { ready: n(a.ready), documents: n(a.documents) })}
                    </span>
                  ) : null}
                </>
              ) : a.failed > 0 ? (
                <>
                  <WarningCircle className="size-icon text-warning" weight="fill" aria-hidden="true" />
                  <span className="font-medium text-primary">{t("knowledge.activity.ready")}</span>
                  <span className="tabular-nums text-secondary">
                    {t("knowledge.activity.partial", { ready: n(a.ready), failed: n(a.failed) })}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle className="size-icon text-success" weight="fill" aria-hidden="true" />
                  <span className="font-medium text-primary">{t("knowledge.activity.ready")}</span>
                  <span className="tabular-nums text-secondary">
                    {t("knowledge.activity.documents", { count: a.ready })}
                  </span>
                </>
              )}
            </m.div>
          ) : null}
        </AnimatePresence>
      </div>
    </MotionScope>
  );
}
