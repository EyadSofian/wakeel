import { useNavigate } from "@tanstack/react-router";
import type { Channel, ChannelSetup } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Select, Sheet } from "@wakeel/ui";
import { useState } from "react";
import { useChannelSetup, useCheckChannel, useDeleteChannel, useUpdateChannel } from "../../api/inbox";
import { useBots } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "../inbox/ChannelMark";
import { ChannelTemplates } from "../inbox/ChannelTemplates";
import { useFilesT } from "../inbox/files-copy";
import { KIND_LABEL } from "../inbox/model";
import { SimulatorDialog } from "./ChannelDialogs";
import { State } from "./ConnectedTable";
import { Facts } from "./Facts";
import { channelState } from "./model";

/** One channel: whether it works, who answers on it, and everything that can be done to it. */
export function ChannelSheet({
  channel,
  onClose,
  ...rest
}: {
  workspaceId: string;
  channel: Channel | undefined;
  agent: string | undefined;
  manage: boolean;
  onSetup: (setup: ChannelSetup) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={channel !== undefined} onOpenChange={(o) => !o && onClose()} title={channel?.name ?? ""}>
      {channel ? <Body key={channel.id} channel={channel} onClose={onClose} {...rest} /> : null}
    </Sheet>
  );
}

function Body({
  workspaceId,
  channel: c,
  agent,
  manage,
  onSetup,
  onClose,
}: {
  workspaceId: string;
  channel: Channel;
  agent: string | undefined;
  manage: boolean;
  onSetup: (setup: ChannelSetup) => void;
  onClose: () => void;
}) {
  const t = useT();
  const s = useSettingsT();
  const f = useFilesT();
  const { formatDate } = useLocale();
  const navigate = useNavigate();
  const update = useUpdateChannel(workspaceId);
  const check = useCheckChannel(workspaceId);
  const del = useDeleteChannel(workspaceId);
  const setup = useChannelSetup(workspaceId);
  const bots = useBots(workspaceId);
  const [confirming, setConfirming] = useState(false);
  const [trying, setTrying] = useState(false);
  const [templates, setTemplates] = useState(false);
  const state = channelState(c);
  const paused = c.status === "paused";
  const error = check.error ?? update.error ?? setup.error;
  const date = (iso: string) => formatDate(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="wk-sheet">
      <div className="wk-sheet__who">
        <ChannelMark kind={c.kind} size="lg" />
        <div className="wk-sheet__who-text">
          <span className="text-title text-primary">{t(KIND_LABEL[c.kind])}</span>
          <State tone={state.tone}>{t(state.label)}</State>
        </div>
      </div>
      {c.healthDetail && c.health !== "healthy" ? (
        <p className="wk-hub__problem">
          <bdi dir="auto">{c.healthDetail}</bdi>
        </p>
      ) : null}
      {error ? <ProblemBanner error={error} /> : null}

      {manage ? (
        <div className="flex flex-wrap gap-5">
          {c.kind === "simulator" ? (
            <Button variant="primary" onClick={() => setTrying(true)}>
              {t("inbox.channels.action.try")}
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={setup.isPending}
              onClick={() => setup.mutate(c.id, { onSuccess: onSetup })}
            >
              {t("inbox.channels.action.setup")}
            </Button>
          )}
          {c.kind === "web_chat" && c.botId ? (
            <Button
              onClick={() =>
                void navigate({
                  to: "/w/$workspaceId/b/$botId/web-chat",
                  params: { workspaceId, botId: c.botId as string },
                  search: { channel: c.id },
                })
              }
            >
              {t("inbox.channels.action.customize")}
            </Button>
          ) : null}
          {c.kind === "whatsapp" ? <Button onClick={() => setTemplates(true)}>{f("templates.manage")}</Button> : null}
          <Button disabled={check.isPending} onClick={() => check.mutate(c.id)}>
            {t("inbox.channels.action.check")}
          </Button>
          <Button
            disabled={update.isPending}
            onClick={() => update.mutate({ id: c.id, patch: { status: paused ? "active" : "paused" } })}
          >
            {t(paused ? "inbox.channels.action.resume" : "inbox.channels.action.pause")}
          </Button>
        </div>
      ) : null}

      {manage ? (
        <Field label={t("inbox.channels.field.agent")} help={t("inbox.channels.field.agentHelp")}>
          {(p) => (
            <Select
              {...p}
              value={c.botId ?? ""}
              disabled={update.isPending}
              onChange={(e) => update.mutate({ id: c.id, patch: { botId: e.target.value || null } })}
            >
              <option value="">{t("inbox.channels.field.agentNone")}</option>
              {(bots.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}

      <Facts
        facts={[
          c.healthDetail && c.health === "healthy" ? [s("hub.address"), c.healthDetail, "ltr"] : undefined,
          manage ? undefined : [s("hub.agent"), agent ?? t("inbox.channels.peopleOnly"), "auto"],
          [s("hub.received"), c.lastReceivedAt ? date(c.lastReceivedAt) : s("hub.never")],
          [s("hub.since"), date(c.createdAt)],
        ]}
      />

      {manage ? (
        <div>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            {t("inbox.channels.delete.confirm")}
          </Button>
        </div>
      ) : null}
      <Dialog
        open={confirming}
        onOpenChange={(o) => !o && setConfirming(false)}
        title={t("inbox.channels.delete.title")}
        description={t("inbox.channels.delete.body")}
        footer={
          <>
            <Button size="large" onClick={() => setConfirming(false)}>
              {t("inbox.channels.cancel")}
            </Button>
            <Button
              size="large"
              variant="danger"
              disabled={del.isPending}
              onClick={() => del.mutate(c.id, { onSuccess: onClose })}
            >
              {t("inbox.channels.delete.confirm")}
            </Button>
          </>
        }
      >
        {del.isError ? <ProblemBanner error={del.error} /> : null}
      </Dialog>
      {templates ? (
        <ChannelTemplates workspaceId={workspaceId} channel={c} onClose={() => setTemplates(false)} />
      ) : null}
      {trying ? <SimulatorDialog workspaceId={workspaceId} channel={c} onClose={() => setTrying(false)} /> : null}
    </div>
  );
}
