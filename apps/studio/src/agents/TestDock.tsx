import { ArrowCounterClockwise, CaretDown, CheckCircle, CircleNotch, Flask, XCircle } from "@phosphor-icons/react";
import { Button, Chip, Composer, PANES, paneStyle, ResizeHandle, TranscriptList, TypingIndicator } from "@wakeel/ui";
import { forwardRef, useMemo, useState } from "react";
import { type MessageKey, useLocale, useT } from "../i18n";
import { usePane } from "../shell/use-pane";
import { fmtMs, liveStatus, timeline } from "./run-timeline";
import { Timeline } from "./Timeline";
import { BotLine, type useTestChat } from "./test-chat";

/**
 * Build's test dock (ADR-089): the test chat with its Chat and Execution trace tabs and Reset, and
 * beside it, under the inspector, the shown run as a list of steps. Both read the same run events
 * the Test page does, so the dock never shows a step that did not happen. Never billed.
 */

type Chat = ReturnType<typeof useTestChat>;
type Pane = ReturnType<typeof usePane>;

export const TestDock = forwardRef<HTMLElement, { chat: Chat; open: boolean; onToggle: () => void; pane: Pane }>(
  function TestDock({ chat, open, onToggle, pane }, ref) {
    const t = useT();
    const [view, setView] = useState<"chat" | "trace">("chat");
    const { spec, transcript, items, send, reset, pending, shownEvents, currentEvents, look, answeredLast } = chat;
    return (
      <section
        ref={ref}
        id="build-dock"
        aria-label={t("build.dock.label")}
        className={`wk-dock ${open ? "" : "wk-dock--folded"}`}
        style={open ? paneStyle(pane.size, pane.spec) : undefined}
      >
        {open ? (
          // Dragged well below its smallest height, the dock folds to its bar, as its caret does.
          <ResizeHandle
            edge="block-start"
            size={pane.size}
            spec={pane.spec}
            label={t("build.dock.resize")}
            controls="build-dock"
            onResize={pane.resize}
            onCommit={pane.commit}
            onCollapse={onToggle}
          />
        ) : null}
        <div className="wk-dock-chat">
          <header className="wk-dock-head">
            <Flask className="size-icon-lg text-secondary" aria-hidden="true" />
            <h2 className="text-body font-semibold text-primary">{t("build.dock.label")}</h2>
            {open ? (
              <div role="tablist" aria-label={t("build.dock.view")} className="wk-dock-tabs">
                {(
                  [
                    ["chat", "build.dock.chat"],
                    ["trace", "build.dock.trace"],
                  ] as const satisfies readonly (readonly [string, MessageKey])[]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={view === id}
                    className="wk-dock-tab"
                    onClick={() => setView(id)}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            ) : null}
            <span className="flex-1" />
            {open ? (
              <Button
                variant="ghost"
                size="compact"
                icon={<ArrowCounterClockwise className="size-icon" aria-hidden="true" />}
                onClick={reset}
                aria-label={t("build.dock.reset")}
              >
                <span className="wk-dock-reset-label">{t("build.dock.resetShort")}</span>
              </Button>
            ) : null}
            <button
              type="button"
              className="wk-icon-button"
              aria-expanded={open}
              aria-label={open ? t("build.dock.hide") : t("build.dock.show")}
              onClick={onToggle}
            >
              <CaretDown className={`size-icon transition-transform ${open ? "" : "rotate-180"}`} aria-hidden="true" />
            </button>
          </header>
          {open ? (
            view === "chat" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <TranscriptList
                  label={t("build.test.conversation")}
                  items={items}
                  footer={
                    transcript.running && !answeredLast ? (
                      <BotLine look={look} answering>
                        <TypingIndicator words={`${liveStatus(currentEvents, t)}…`} />
                      </BotLine>
                    ) : null
                  }
                  empty={
                    // Centred in the dock, the starters right under it (review, 2026-12-12).
                    <div className="wk-dock-empty">
                      <p className="text-body font-semibold text-primary">{t("build.test.talk")}</p>
                      <p className="wk-dock-empty-detail text-small text-secondary">{t("build.dock.emptyDetail")}</p>
                      {spec.starters.length > 0 ? (
                        <div className="flex flex-wrap justify-center gap-2 pt-2">
                          {spec.starters.map((s) => (
                            <Chip key={s} pressed={false} onClick={() => void send(s)}>
                              <span dir="auto">{s}</span>
                            </Chip>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  }
                />
                <div className="px-6 pb-5">
                  <Composer
                    onSend={(text) => void send(text)}
                    disabled={transcript.running || Boolean(pending)}
                    placeholder={t("build.dock.placeholder")}
                    label={t("build.test.messageLabel")}
                    sendLabel={t("build.test.send")}
                    sendHint={t("build.test.sendHint")}
                  />
                </div>
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                <Timeline events={shownEvents} empty={t("build.test.timelineEmpty")} />
              </div>
            )
          ) : null}
        </div>
        {open ? <TraceColumn chat={chat} /> : null}
      </section>
    );
  },
);

/** The shown run as the reference's trace list: step, detail, status and duration. */
function TraceColumn({ chat }: { chat: Chat }) {
  const { t, locale, formatNumber } = useLocale();
  const { order, shown, setShown, shownEvents } = chat;
  const { rows, summary } = useMemo(() => timeline(shownEvents, t, locale), [shownEvents, t, locale]);
  const pane = usePane("build.trace", PANES.trace);
  return (
    <aside
      id="build-trace"
      aria-label={t("build.dock.trace")}
      className="wk-dock-trace"
      style={paneStyle(pane.size, pane.spec)}
    >
      <ResizeHandle
        edge="inline-start"
        size={pane.size}
        spec={pane.spec}
        label={t("build.trace.resize")}
        controls="build-trace"
        onResize={pane.resize}
        onCommit={pane.commit}
      />
      <header className="wk-dock-head">
        <h2 className="text-body font-semibold text-primary">{t("build.dock.trace")}</h2>
        <span className="flex-1" />
        {order.length > 1 ? (
          <div className="flex gap-2">
            {order.map((id, i) => (
              <Chip
                key={id}
                pressed={id === shown}
                onClick={() => setShown(id)}
                aria-label={t("build.trace.run", { n: formatNumber(i + 1) })}
              >
                {formatNumber(i + 1)}
              </Chip>
            ))}
          </div>
        ) : null}
        {shown && summary.ms !== undefined ? (
          <span dir="auto" className="text-small text-tertiary tabular-nums">
            {fmtMs(summary.ms, t, locale)}
          </span>
        ) : null}
      </header>
      {rows.length === 0 ? (
        <p className="px-6 py-5 text-small text-tertiary">{t("build.trace.empty")}</p>
      ) : (
        <ol className="wk-trace-list">
          {rows.map((r) => (
            <li key={r.key} className="wk-trace-row" data-status={r.status}>
              <span className="wk-trace-dot" aria-hidden="true">
                {r.status === "ok" ? (
                  <CheckCircle className="size-icon-lg text-success" weight="fill" />
                ) : r.status === "error" ? (
                  <XCircle className="size-icon-lg text-error" weight="fill" />
                ) : (
                  <CircleNotch className="wk-spin size-icon-lg text-accent" weight="bold" />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span dir="auto" className="truncate text-body font-medium text-primary">
                  {r.label}
                </span>
                {r.error || r.detail ? (
                  <span dir="auto" className={`truncate text-small ${r.error ? "text-error" : "text-tertiary"}`}>
                    {r.error ? r.error.title : r.detail}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-small text-secondary tabular-nums">
                <bdi>{r.status === "running" ? "…" : fmtMs(r.ms, t, locale)}</bdi>
                <span className="sr-only">
                  {r.status === "ok"
                    ? t("build.trace.ok")
                    : r.status === "error"
                      ? t("build.trace.error")
                      : t("build.trace.running")}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
