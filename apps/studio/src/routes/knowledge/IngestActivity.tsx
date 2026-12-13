import { CheckCircle, CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { MotionScope, useMotionTokens } from "@wakeel/ui";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { type Activity, READY_NOTICE_MS } from "./ingest";

/**
 * The bot's ingestion in one floating line (ADR-082). While sources are read it shows the real
 * counters; when the last one settles it turns into "Knowledge ready" for a few seconds and folds
 * away. It never appears for knowledge that was already settled when the screen opened.
 */
export function IngestActivity({ activity: a }: { activity: Activity | undefined }) {
  const tokens = useMotionTokens();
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
    const t = setTimeout(() => setNotice(false), READY_NOTICE_MS);
    return () => clearTimeout(t);
  }, [settled]);

  const show = a !== undefined && (!a.settled || notice);
  const n = (v: number) => v.toLocaleString("en");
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
                    Reading {n(a.working)} {a.working === 1 ? "source" : "sources"}
                  </span>
                  {a.documents > 0 ? (
                    <span className="tabular-nums text-secondary">
                      {n(a.ready)} of {n(a.documents)} ready
                    </span>
                  ) : null}
                </>
              ) : a.failed > 0 ? (
                <>
                  <WarningCircle className="size-icon text-warning" weight="fill" aria-hidden="true" />
                  <span className="font-medium text-primary">Knowledge ready</span>
                  <span className="tabular-nums text-secondary">
                    {n(a.ready)} ready · {n(a.failed)} could not be read
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle className="size-icon text-success" weight="fill" aria-hidden="true" />
                  <span className="font-medium text-primary">Knowledge ready</span>
                  <span className="tabular-nums text-secondary">
                    {n(a.ready)} {a.ready === 1 ? "document" : "documents"}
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
