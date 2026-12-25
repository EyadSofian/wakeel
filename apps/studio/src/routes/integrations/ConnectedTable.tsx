import { useMemo } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import { useLocale, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ChannelMark } from "../inbox/ChannelMark";
import { useIntegrationMessages } from "../workspace/integration-provider-copy";
import { APP_TONE, appAddress, type Connected, channelState, type Tone } from "./model";
import "../../styles/settings.css";

const COLUMNS = ["name", "status", "details", "last"] as const;

/** Everything connected, one row each: what it is, whether it works, who answers or where it is. */
export function ConnectedTable({
  rows,
  nameOf,
  agentOf,
  onOpen,
}: {
  rows: Connected[];
  nameOf: (row: Connected) => string;
  agentOf: (botId: string) => string | undefined;
  onOpen: (row: Connected) => void;
}) {
  const t = useSettingsT();
  const tAll = useT();
  const tApp = useIntegrationMessages();
  const { locale } = useLocale();
  // No year: these are recent, and with it the last column was cut on a laptop.
  const when = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
    [locale],
  );
  return (
    <table className="wk-grid" aria-label={t("hub.connected")}>
      <thead>
        <tr>
          {COLUMNS.map((c) => (
            <th key={c} scope="col">
              {t(`hub.col.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const state = r.type === "channel" ? channelState(r.item) : undefined;
          const agent = r.type === "channel" && r.item.botId ? (agentOf(r.item.botId) ?? "—") : undefined;
          const last = r.type === "channel" ? r.item.lastReceivedAt : r.item.lastCheckedAt;
          return (
            <tr
              key={r.item.id}
              tabIndex={0}
              onClick={() => onOpen(r)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(r);
                }
              }}
            >
              <td className="wk-grid__fill">
                <span className="wk-hub__who">
                  {r.type === "channel" ? <ChannelMark kind={r.item.kind} /> : <AppMark provider={r.item.provider} />}
                  <span className="flex min-w-0 flex-col">
                    {/* bdi, not dir="auto": an Arabic name keeps its direction but stays at the row's start. */}
                    <span className="wk-grid__title truncate">
                      <bdi dir="auto">{r.item.name}</bdi>
                    </span>
                    <span className="wk-hub__kind truncate">
                      {nameOf(r)}
                      {/* A working channel's detail is its number or page; a broken one's is in its panel. */}
                      {r.type === "channel" && r.item.health === "healthy" && r.item.healthDetail ? (
                        <>
                          {" · "}
                          <bdi dir="ltr">{r.item.healthDetail}</bdi>
                        </>
                      ) : null}
                    </span>
                  </span>
                </span>
              </td>
              <td>
                {r.type === "channel" && state ? (
                  <State tone={state.tone}>{tAll(state.label)}</State>
                ) : r.type === "app" ? (
                  <State tone={APP_TONE[r.item.status]}>{tApp(`integrations.status.${r.item.status}`)}</State>
                ) : null}
              </td>
              <td className="wk-grid__muted wk-hub__detail">
                {r.type === "app" ? (
                  <bdi dir="ltr">{appAddress(r.item) ?? "—"}</bdi>
                ) : agent ? (
                  <bdi dir="auto">{t("hub.answeredBy", { agent })}</bdi>
                ) : (
                  tAll("inbox.channels.peopleOnly")
                )}
              </td>
              <td className="wk-grid__muted">{last ? when.format(new Date(last)) : t("hub.never")}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A state in words with its dot; the colour is never the only sign. */
export function State({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span className="wk-hub__state">
      <span className="wk-dot" data-tone={tone} aria-hidden="true" />
      {children}
    </span>
  );
}
