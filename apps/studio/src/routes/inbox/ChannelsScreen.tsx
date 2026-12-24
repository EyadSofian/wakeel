import { useNavigate } from "@tanstack/react-router";
import type { Channel, ChannelKind, ChannelSetup } from "@wakeel/contracts/browser";
import { Badge, Button, buttonClasses, Dialog, EmptyState, Field, Input, Select, Skeleton, Textarea } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { MoreHorizontal } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import {
  useChannelSetup,
  useChannels,
  useCheckChannel,
  useCreateChannel,
  useDeleteChannel,
  useSimulate,
  useUpdateChannel,
} from "../../api/inbox";
import { useBots, useWorkspace } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Menu, MenuItem } from "../../shell/Menu";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "./ChannelMark";
import { ChannelTemplates } from "./ChannelTemplates";
import { useFilesT } from "./files-copy";
import { CONNECTABLE_KINDS, KIND_LABEL } from "./model";

/** What each connectable kind is called in the gallery, in the order a customer usually wants them. */
const GALLERY: { kind: ChannelKind; about: MessageKey }[] = [
  { kind: "whatsapp", about: "inbox.channels.about.whatsapp" },
  { kind: "messenger", about: "inbox.channels.about.messenger" },
  { kind: "instagram", about: "inbox.channels.about.instagram" },
  { kind: "web_chat", about: "inbox.channels.about.webChat" },
  { kind: "custom", about: "inbox.channels.about.custom" },
];

/**
 * Channels (ADR-114): a gallery of what can be connected, each as its own tile with its mark, and
 * below it the channels already connected as cards with their state. The gallery is the empty state.
 */
export function ChannelsScreen({
  workspaceId,
  connect,
  agent,
}: {
  workspaceId: string;
  /** Opens the connect dialog for this kind at once (a link from an agent's Integrations page). */
  connect?: ChannelKind | undefined;
  agent?: string | undefined;
}) {
  const t = useT();
  const { locale } = useLocale();
  const workspace = useWorkspace(workspaceId);
  const manage = workspace.data?.permissions.includes("inbox.manage_channels") ?? false;
  const channels = useChannels(workspaceId);
  const bots = useBots(workspaceId);
  const [creating, setCreating] = useState<ChannelKind | undefined>(
    connect && CONNECTABLE_KINDS.includes(connect) ? connect : undefined,
  );
  const [shown, setShown] = useState<{ channel: Channel; setup: ChannelSetup } | undefined>();
  const when = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);
  const botName = (id: string | null) => bots.data?.find((b) => b.id === id)?.name;
  const connected = channels.data ?? [];

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader title={t("inbox.channels.title")} description={t("inbox.channels.description")} />
        <section className="wk-section" aria-labelledby="channels-yours">
          <h2 id="channels-yours" className="wk-section__title">
            {t("inbox.channels.yours")}
          </h2>
          {channels.isError ? (
            <ProblemBanner error={channels.error} />
          ) : channels.isPending ? (
            <div className="wk-connected" aria-hidden="true">
              {[0, 1].map((i) => (
                <div key={i} className="wk-tile">
                  <Skeleton className="h-9 w-9" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              ))}
            </div>
          ) : connected.length === 0 ? (
            <div className="wk-dashboard-table">
              <EmptyState title={t("inbox.channels.empty.title")} detail={t("inbox.channels.empty.detail")} />
            </div>
          ) : (
            <div className="wk-connected">
              {connected.map((c) => (
                <ChannelCard
                  key={c.id}
                  workspaceId={workspaceId}
                  channel={c}
                  manage={manage}
                  agent={botName(c.botId)}
                  last={c.lastReceivedAt ? when.format(new Date(c.lastReceivedAt)) : t("inbox.channels.never")}
                  onSetup={(setup) => setShown({ channel: c, setup })}
                />
              ))}
            </div>
          )}
        </section>
        {manage ? (
          <section className="wk-section" aria-labelledby="channels-connect">
            <h2 id="channels-connect" className="wk-section__title">
              {t("inbox.channels.connect.title")}
            </h2>
            <div className="wk-tiles">
              {GALLERY.map((g) => (
                <button
                  key={g.kind}
                  type="button"
                  className="wk-tile wk-tile--button"
                  onClick={() => setCreating(g.kind)}
                >
                  <ChannelMark kind={g.kind} size="md" />
                  <span className="wk-tile__name">{t(KIND_LABEL[g.kind])}</span>
                </button>
              ))}
              <button type="button" className="wk-tile wk-tile--button" onClick={() => setCreating("simulator")}>
                <ChannelMark kind="simulator" size="md" />
                <span className="wk-tile__name">{t(KIND_LABEL.simulator)}</span>
              </button>
              <button type="button" className="wk-tile wk-tile--button" disabled>
                <ChannelMark kind="telegram" size="md" />
                <span className="wk-tile__name">{t(KIND_LABEL.telegram)}</span>
                <Badge>{t("inbox.channels.soon")}</Badge>
              </button>
            </div>
          </section>
        ) : null}
      </Page>
      {creating ? (
        <CreateChannelDialog
          workspaceId={workspaceId}
          kind={creating}
          agent={agent}
          onClose={() => setCreating(undefined)}
          onCreated={(channel, setup) => {
            setCreating(undefined);
            setShown({ channel, setup });
          }}
        />
      ) : null}
      {shown ? <SetupDialog channel={shown.channel} setup={shown.setup} onClose={() => setShown(undefined)} /> : null}
    </AppShell>
  );
}

function ChannelCard({
  workspaceId,
  channel: c,
  manage,
  agent,
  last,
  onSetup,
}: {
  workspaceId: string;
  channel: Channel;
  manage: boolean;
  agent: string | undefined;
  last: string;
  onSetup: (setup: ChannelSetup) => void;
}) {
  const t = useT();
  const update = useUpdateChannel(workspaceId);
  const check = useCheckChannel(workspaceId);
  const del = useDeleteChannel(workspaceId);
  const setup = useChannelSetup(workspaceId);
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [trying, setTrying] = useState(false);
  const [templates, setTemplates] = useState(false);
  const f = useFilesT();
  const paused = c.status === "paused";
  const tone =
    c.status !== "active"
      ? "warning"
      : c.health === "error"
        ? "error"
        : c.health === "warning"
          ? "warning"
          : c.health === "healthy"
            ? "success"
            : undefined;
  const problem = check.error ?? update.error ?? setup.error;
  return (
    <article className="wk-tile" aria-label={c.name}>
      <div className="flex items-center gap-5">
        <ChannelMark kind={c.kind} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="truncate text-title text-primary">
            <bdi dir="auto">{c.name}</bdi>
          </h3>
          <p className="text-small text-secondary">{t(KIND_LABEL[c.kind])}</p>
        </div>
        {manage ? (
          <Menu
            label={t("inbox.channels.actions")}
            align="end"
            triggerClassName={buttonClasses("ghost", "compact")}
            trigger={<MoreHorizontal className="size-icon" aria-hidden="true" />}
          >
            {(close) => (
              <>
                {c.kind === "simulator" ? (
                  <MenuItem
                    onSelect={() => {
                      close();
                      setTrying(true);
                    }}
                  >
                    {t("inbox.channels.action.try")}
                  </MenuItem>
                ) : (
                  <MenuItem
                    onSelect={() => {
                      close();
                      setup.mutate(c.id, { onSuccess: onSetup });
                    }}
                  >
                    {t("inbox.channels.action.setup")}
                  </MenuItem>
                )}
                {c.kind === "web_chat" && c.botId ? (
                  <MenuItem
                    onSelect={() => {
                      close();
                      void navigate({
                        to: "/w/$workspaceId/b/$botId/web-chat",
                        params: { workspaceId, botId: c.botId as string },
                        search: { channel: c.id },
                      });
                    }}
                  >
                    {t("inbox.channels.action.customize")}
                  </MenuItem>
                ) : null}
                {c.kind === "whatsapp" ? (
                  <MenuItem
                    onSelect={() => {
                      close();
                      setTemplates(true);
                    }}
                  >
                    {f("templates.manage")}
                  </MenuItem>
                ) : null}
                <MenuItem
                  onSelect={() => {
                    close();
                    check.mutate(c.id);
                  }}
                >
                  {t("inbox.channels.action.check")}
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    close();
                    update.mutate({ id: c.id, patch: { status: paused ? "active" : "paused" } });
                  }}
                >
                  {t(paused ? "inbox.channels.action.resume" : "inbox.channels.action.pause")}
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    close();
                    setConfirm(true);
                  }}
                >
                  {t("inbox.channels.action.delete")}
                </MenuItem>
              </>
            )}
          </Menu>
        ) : null}
      </div>
      <p className="flex items-center gap-4 text-body text-primary">
        <span className="wk-dot" data-tone={tone} aria-hidden="true" />
        {c.status !== "active" ? t(`inbox.channelStatus.${c.status}`) : t(`inbox.health.${c.health}`)}
        {c.healthDetail ? (
          <span className="truncate text-secondary">
            <bdi dir="auto">· {c.healthDetail}</bdi>
          </span>
        ) : null}
      </p>
      <dl className="wk-facts">
        <dt className="text-secondary">{t("inbox.channels.col.agent")}</dt>
        <dd className="m-0 truncate text-primary">
          {c.botId ? <bdi dir="auto">{agent ?? c.botId}</bdi> : t("inbox.channels.peopleOnly")}
        </dd>
        <dt className="text-secondary">{t("inbox.channels.col.last")}</dt>
        <dd className="m-0 truncate text-primary">{last}</dd>
      </dl>
      {problem ? <ProblemBanner error={problem} /> : null}
      <Dialog
        open={confirm}
        onOpenChange={(o) => !o && setConfirm(false)}
        title={t("inbox.channels.delete.title")}
        description={t("inbox.channels.delete.body")}
        footer={
          <>
            <Button size="large" onClick={() => setConfirm(false)}>
              {t("inbox.channels.cancel")}
            </Button>
            <Button
              size="large"
              variant="danger"
              disabled={del.isPending}
              onClick={() => del.mutate(c.id, { onSuccess: () => setConfirm(false) })}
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
    </article>
  );
}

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

function CreateChannelDialog({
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
          <p className="text-small text-secondary">
            {t(GALLERY.find((g) => g.kind === kind)?.about ?? "inbox.channels.about.simulator")}
          </p>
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

function SetupDialog({ channel, setup, onClose }: { channel: Channel; setup: ChannelSetup; onClose: () => void }) {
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

function SimulatorDialog({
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
