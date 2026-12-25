import { Link, useNavigate } from "@tanstack/react-router";
import { BRIDGE_EVENT_TYPES, type ChannelKind, type StudioConnection } from "@wakeel/contracts/browser";
import { Badge, Button, buttonClasses, Card, Dialog, EmptyState, Field, Input, Select, Skeleton } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { useConnections, useCreateConnection } from "../../api/connections";
import { useChannels } from "../../api/inbox";
import { useWorkspace } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "../inbox/ChannelMark";
import { KIND_LABEL } from "../inbox/model";
import { connectionStatus, deliveryStatus, TARGET_LABELS, webhookHost } from "./model";
import { EventChecklist, ShownOnceDialog } from "./parts";
import "../../styles/settings.css";

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
/** A URL scheme, not copy: the same in every locale. */
const URL_PLACEHOLDER = "https://";

const OFFERED: { kind: ChannelKind; about: MessageKey }[] = [
  { kind: "whatsapp", about: "inbox.channels.about.whatsapp" },
  { kind: "messenger", about: "inbox.channels.about.messenger" },
  { kind: "instagram", about: "inbox.channels.about.instagram" },
  { kind: "web_chat", about: "inbox.channels.about.webChat" },
];

/** The mark a developer connection wears, guessed from what the builder called it; plain webhook otherwise. */
function markFor(name: string): ChannelKind | "chatwoot" {
  if (/chatwoot/i.test(name)) return "chatwoot";
  if (/whatsapp/i.test(name)) return "whatsapp";
  if (/messenger|facebook/i.test(name)) return "messenger";
  if (/instagram/i.test(name)) return "instagram";
  if (/telegram/i.test(name)) return "telegram";
  return "custom";
}

/**
 * Integrations of one agent (design system §5.11, task 5.5): where it answers customers (the
 * channels of ADR-114) and the developer connections that talk to it over the Bridge API, a row each
 * with its state and its last webhook delivery. Laid out as Settings → Integrations is (ADR-140).
 */
export function ConnectionsScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useT();
  const connections = useConnections(workspaceId, botId);
  const mayReadInbox = useWorkspace(workspaceId).data?.permissions.includes("inbox.read") ?? false;
  const channels = useChannels(workspaceId, mayReadInbox);
  const [creating, setCreating] = useState(false);
  const icon = <Plus className="size-icon" strokeWidth={1.5} aria-hidden="true" />;

  const crumbs = useAgentCrumbs(workspaceId, botId);
  return (
    <AppShell bar={false} active="Connections" workspaceId={workspaceId} botId={botId}>
      <Page crumbs={crumbs}>
        <PageHeader title={t("connections.title")} description={t("connections.description")} />

        <section className="wk-hub__section" aria-labelledby="int-channels">
          <h2 id="int-channels" className="wk-hub__title">
            {t("connections.channels.title")}
          </h2>
          <div className="wk-hub__grid">
            {OFFERED.map((o) => {
              const answering = channels.data?.filter((c) => c.kind === o.kind && c.botId === botId).length ?? 0;
              return (
                <article key={o.kind} className="wk-app" aria-label={t(KIND_LABEL[o.kind])}>
                  <div className="wk-app__head">
                    <ChannelMark kind={o.kind} size="lg" />
                    <Link
                      to="/w/$workspaceId/settings/integrations"
                      params={{ workspaceId }}
                      search={{ connect: o.kind, agent: botId }}
                      className={buttonClasses("secondary", "compact")}
                    >
                      {t("connections.channels.connect")}
                    </Link>
                  </div>
                  <h3 className="wk-app__name">{t(KIND_LABEL[o.kind])}</h3>
                  <p className="wk-app__about">{t(o.about)}</p>
                  {answering > 0 ? (
                    <p className="wk-app__count">
                      <span className="wk-dot" data-tone="success" aria-hidden="true" />
                      {t("connections.channels.answering")}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>

        <section className="wk-hub__section" aria-labelledby="int-developers">
          <div className="flex items-center justify-between gap-6">
            <h2 id="int-developers" className="wk-hub__title">
              {t("connections.developers.title")}
            </h2>
            <Button icon={icon} onClick={() => setCreating(true)}>
              {t("connections.new")}
            </Button>
          </div>
          {connections.isError ? (
            <ProblemBanner error={connections.error} />
          ) : connections.isPending ? (
            <Card label={t("connections.developers.title")} busy>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </Card>
          ) : connections.data.length === 0 ? (
            <Card>
              <EmptyState title={t("connections.empty.title")} detail={t("connections.empty.detail")} />
            </Card>
          ) : (
            <div className="wk-dashboard-table">
              <DeveloperTable workspaceId={workspaceId} botId={botId} rows={connections.data} />
            </div>
          )}
        </section>
      </Page>
      <CreateConnectionDialog
        workspaceId={workspaceId}
        botId={botId}
        open={creating}
        onClose={() => setCreating(false)}
      />
    </AppShell>
  );
}

const COLUMNS = [
  "connections.col.name",
  "connections.col.status",
  "connections.col.webhook",
  "connections.col.lastDelivery",
] as const;

/** The developer connections, one row each: which version it runs, where its webhooks go, how the last one went. */
function DeveloperTable({
  workspaceId,
  botId,
  rows,
}: {
  workspaceId: string;
  botId: string;
  rows: StudioConnection[];
}) {
  const { t, formatDate } = useLocale();
  const navigate = useNavigate();
  return (
    <table className="wk-grid" aria-label={t("connections.developers.title")}>
      <thead>
        <tr>
          {COLUMNS.map((c) => (
            <th key={c} scope="col">
              {t(c)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => {
          const status = connectionStatus(c);
          const last = c.lastDelivery ? deliveryStatus(c.lastDelivery) : undefined;
          const to = {
            to: "/w/$workspaceId/b/$botId/connections/$connectionId",
            params: { workspaceId, botId, connectionId: c.id },
          } as const;
          return (
            <tr key={c.id} onClick={() => void navigate(to)}>
              <td className="wk-grid__fill">
                <span className="wk-hub__who">
                  <ChannelMark kind={markFor(c.name)} />
                  <span className="flex min-w-0 flex-col">
                    {/* bdi, not dir="auto": an Arabic name keeps its direction but stays at the row's start. */}
                    <Link {...to} className="wk-grid__title truncate" onClick={(e) => e.stopPropagation()}>
                      <bdi dir="auto">{c.name}</bdi>
                    </Link>
                    <span className="wk-hub__kind">{t(TARGET_LABELS[c.target])}</span>
                  </span>
                </span>
              </td>
              <td>
                <Badge tone={status.tone}>{t(status.label)}</Badge>
              </td>
              <td className="wk-grid__muted">
                {c.webhookUrl ? <bdi dir="ltr">{webhookHost(c.webhookUrl)}</bdi> : t("connections.none")}
              </td>
              <td>
                {c.lastDelivery && last ? (
                  <span className="flex flex-col">
                    <span className="wk-hub__state">
                      <span className="wk-dot" data-tone={last.tone} aria-hidden="true" />
                      {t(last.label)}
                    </span>
                    <span className="wk-hub__kind">{formatDate(new Date(c.lastDelivery.at), DATE_TIME)}</span>
                  </span>
                ) : (
                  <span className="wk-grid__muted">{t("connections.noneYet")}</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CreateConnectionDialog({
  workspaceId,
  botId,
  open,
  onClose,
}: {
  workspaceId: string;
  botId: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const create = useCreateConnection(workspaceId, botId);
  const [name, setName] = useState("");
  const [target, setTarget] = useState<"production" | "draft">("production");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [events, setEvents] = useState<string[]>([...BRIDGE_EVENT_TYPES]);
  const errors = fieldErrors(create.error);

  const close = () => {
    create.reset();
    setName("");
    setTarget("production");
    setWebhookUrl("");
    setEvents([...BRIDGE_EVENT_TYPES]);
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({
      name,
      target,
      subscribedEvents: events as typeof BRIDGE_EVENT_TYPES,
      ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
    } as Parameters<typeof create.mutate>[0]);
  };

  if (create.data) {
    return (
      <ShownOnceDialog
        open={open}
        title={t("connections.create.secretTitle")}
        label={t("connections.secret.title")}
        value={create.data.signingSecret}
        onClose={close}
      />
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={t("connections.create.title")}
      footer={
        <>
          <Button size="large" onClick={close}>
            {t("connections.cancel")}
          </Button>
          <Button type="submit" form="connection-form" variant="primary" size="large" disabled={create.isPending}>
            {t("connections.create.submit")}
          </Button>
        </>
      }
    >
      <form id="connection-form" className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("connections.field.name")} help={t("connections.field.name.help")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("connections.field.runs")} help={t("connections.field.runs.help")} error={errors["target"]}>
          {(p) => (
            <Select {...p} value={target} onChange={(e) => setTarget(e.target.value as "production" | "draft")}>
              <option value="production">{t(TARGET_LABELS.production)}</option>
              <option value="draft">{t(TARGET_LABELS.draft)}</option>
            </Select>
          )}
        </Field>
        <Field
          label={t("connections.field.webhook")}
          help={t("connections.field.webhook.help")}
          error={errors["webhookUrl"]}
        >
          {(p) => (
            <Input
              {...p}
              dir="ltr"
              inputMode="url"
              placeholder={URL_PLACEHOLDER}
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
            />
          )}
        </Field>
        <EventChecklist value={events} onChange={setEvents} />
      </form>
    </Dialog>
  );
}
