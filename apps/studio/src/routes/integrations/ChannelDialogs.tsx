import type { Channel, ChannelKind, ChannelSetup } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { type FormEvent, useState } from "react";
import { useCreateChannel, useSimulate } from "../../api/inbox";
import { useBots } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "../inbox/ChannelMark";
import { KIND_LABEL } from "../inbox/model";
import { CHANNEL_ABOUT } from "./model";

type Fields = Record<string, string>;

/** The settings and secrets each kind asks for. Secrets are sealed on the server and never read back. */
const FIELDS: Record<ChannelKind, { settings: string[]; secrets: string[] }> = {
  whatsapp: { settings: ["phoneNumberId"], secrets: ["accessToken", "appSecret"] },
  messenger: { settings: ["accountId"], secrets: ["accessToken", "appSecret"] },
  instagram: { settings: ["accountId"], secrets: ["accessToken", "appSecret"] },
  web_chat: { settings: ["title", "greeting", "color", "language", "origins"], secrets: [] },
  custom: { settings: ["outboundUrl"], secrets: [] },
  simulator: { settings: [], secrets: [] },
  telegram: { settings: [], secrets: [] },
  email: { settings: [], secrets: [] },
};

/** Connects one channel: its name, who answers on it, and what its provider needs. */
export function CreateChannelDialog({
  workspaceId,
  kind,
  agent,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  kind: ChannelKind;
  agent?: string | undefined;
  onClose: () => void;
  onCreated: (channel: Channel, setup: ChannelSetup) => void;
}) {
  const t = useT();
  const create = useCreateChannel(workspaceId);
  const bots = useBots(workspaceId);
  const [name, setName] = useState("");
  const [botId, setBotId] = useState(agent ?? "");
  const [values, setValues] = useState<Fields>({ language: "ar" });
  const errors = fieldErrors(create.error);
  const spec = FIELDS[kind];
  const set = (k: string) => (v: string) => setValues((x) => ({ ...x, [k]: v }));
  const close = () => {
    create.reset();
    setName("");
    setBotId("");
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const settings: Record<string, string | string[]> = {};
    for (const key of spec.settings) {
      const v = (values[key] ?? "").trim();
      if (!v) continue;
      settings[key] =
        key === "origins"
          ? v
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
          : v;
    }
    const secrets: Record<string, string> = {};
    for (const key of spec.secrets) if ((values[key] ?? "").trim()) secrets[key] = (values[key] ?? "").trim();
    create.mutate(
      { kind, name, settings, secrets, ...(botId ? { botId } : {}) } as Parameters<typeof create.mutate>[0],
      {
        onSuccess: (r) => {
          close();
          onCreated(r.channel, r.setup);
        },
      },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && close()}
      title={t("inbox.channels.create.titleFor", { channel: t(KIND_LABEL[kind]) })}
      footer={
        <>
          <Button size="large" onClick={close}>
            {t("inbox.channels.cancel")}
          </Button>
          <Button type="submit" form="channel-form" variant="primary" size="large" disabled={create.isPending}>
            {t("inbox.channels.create.submit")}
          </Button>
        </>
      }
    >
      <form id="channel-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        <div className="flex items-center gap-3">
          <ChannelMark kind={kind} size="lg" />
          <p className="text-small text-secondary">{t(CHANNEL_ABOUT[kind])}</p>
        </div>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("inbox.channels.field.name")} help={t("inbox.channels.field.nameHelp")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("inbox.channels.field.agent")} help={t("inbox.channels.field.agentHelp")}>
          {(p) => (
            <Select {...p} value={botId} onChange={(e) => setBotId(e.target.value)}>
              <option value="">{t("inbox.channels.field.agentNone")}</option>
              {(bots.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {spec.settings.map((key) => (
          <SettingField key={key} id={key} value={values[key] ?? ""} onChange={set(key)} />
        ))}
        {spec.secrets.map((key) => (
          <Field
            key={key}
            label={t(`inbox.channels.field.${key as "accessToken" | "appSecret"}`)}
            help={t("inbox.channels.field.secretHelp")}
          >
            {(p) => (
              <Input
                {...p}
                dir="ltr"
                autoComplete="off"
                value={values[key] ?? ""}
                onChange={(e) => set(key)(e.target.value)}
              />
            )}
          </Field>
        ))}
      </form>
    </Dialog>
  );
}

function SettingField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = useT();
  if (id === "language") {
    return (
      <Field label={t("inbox.channels.field.language")}>
        {(p) => (
          <Select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="ar">{t("inbox.channels.language.ar")}</option>
            <option value="en">{t("inbox.channels.language.en")}</option>
          </Select>
        )}
      </Field>
    );
  }
  if (id === "origins") {
    return (
      <Field label={t("inbox.channels.field.origins")} help={t("inbox.channels.field.originsHelp")}>
        {(p) => <Textarea {...p} dir="ltr" rows={3} value={value} onChange={(e) => onChange(e.target.value)} />}
      </Field>
    );
  }
  const label = {
    phoneNumberId: "inbox.channels.field.phoneNumberId",
    accountId: "inbox.channels.field.accountId",
    title: "inbox.channels.field.title",
    greeting: "inbox.channels.field.greeting",
    color: "inbox.channels.field.color",
    outboundUrl: "inbox.channels.field.outboundUrl",
  } as const;
  const help = {
    color: "inbox.channels.field.colorHelp",
    outboundUrl: "inbox.channels.field.outboundUrlHelp",
  } as const;
  const ltr = id === "phoneNumberId" || id === "accountId" || id === "color" || id === "outboundUrl";
  return (
    <Field
      label={t(label[id as keyof typeof label])}
      {...(id in help ? { help: t(help[id as keyof typeof help]) } : {})}
    >
      {(p) => <Input {...p} dir={ltr ? "ltr" : "auto"} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

function Copyable({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-small text-secondary">{label}</span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md bg-muted p-2 text-code-small" dir="ltr">
          {value}
        </code>
        <Button
          size="compact"
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => setCopied(true));
          }}
        >
          {t(copied ? "inbox.setup.copied" : "inbox.setup.copy")}
        </Button>
      </div>
    </div>
  );
}

/** What to paste into the provider. The secrets in it are shown once. */
export function SetupDialog({
  channel,
  setup,
  onClose,
}: {
  channel: Channel;
  setup: ChannelSetup;
  onClose: () => void;
}) {
  const t = useT();
  const embed =
    channel.kind === "web_chat" && setup.webhookUrl ? `<script src="${setup.webhookUrl}" async></script>` : null;
  const help =
    channel.kind === "web_chat"
      ? "inbox.setup.help.webChat"
      : channel.kind === "custom"
        ? "inbox.setup.help.custom"
        : channel.kind === "simulator"
          ? "inbox.setup.help.simulator"
          : "inbox.setup.help.meta";
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("inbox.setup.title", { name: channel.name })}
      description={t(help)}
      footer={
        <Button size="large" variant="primary" onClick={onClose}>
          {t("inbox.setup.done")}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {embed ? <Copyable label={t("inbox.setup.embed")} value={embed} /> : null}
        {setup.webhookUrl && channel.kind !== "web_chat" ? (
          <Copyable label={t("inbox.setup.webhook")} value={setup.webhookUrl} />
        ) : null}
        {setup.verifyToken ? <Copyable label={t("inbox.setup.verifyToken")} value={setup.verifyToken} /> : null}
        {setup.signingKey && channel.kind === "custom" ? (
          <Copyable label={t("inbox.setup.signingKey")} value={setup.signingKey} />
        ) : null}
        <p className="text-small text-secondary">{t("inbox.setup.shownOnce")}</p>
      </div>
    </Dialog>
  );
}

/** Writes to an agent as a customer would, on the simulator channel. */
export function SimulatorDialog({
  workspaceId,
  channel,
  onClose,
}: {
  workspaceId: string;
  channel: Channel;
  onClose: () => void;
}) {
  const t = useT();
  const sim = useSimulate(workspaceId);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    sim.mutate(
      {
        channelId: channel.id,
        customer: (name.trim() || "customer-1").slice(0, 100),
        ...(name.trim() ? { name: name.trim() } : {}),
        text,
      },
      { onSuccess: () => setText("") },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("inbox.simulator.title")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("inbox.simulator.close")}
          </Button>
          <Button
            type="submit"
            form="sim-form"
            variant="primary"
            size="large"
            disabled={sim.isPending || text.trim() === ""}
          >
            {t("inbox.simulator.send")}
          </Button>
        </>
      }
    >
      <form id="sim-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {sim.isError ? <ProblemBanner error={sim.error} /> : null}
        {sim.isSuccess ? <p className="text-small text-success">{t("inbox.simulator.sent")}</p> : null}
        <Field label={t("inbox.simulator.customer")}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("inbox.simulator.message")}>
          {(p) => <Textarea {...p} dir="auto" rows={3} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}
