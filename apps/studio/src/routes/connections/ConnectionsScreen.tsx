import { Link } from "@tanstack/react-router";
import { BRIDGE_EVENT_TYPES, type ChannelKind, type StudioConnection } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  buttonClasses,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
} from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { useConnections, useCreateConnection } from "../../api/connections";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "../inbox/ChannelMark";
import { KIND_LABEL } from "../inbox/model";
import { connectionStatus, deliveryStatus, TARGET_LABELS, webhookHost } from "./model";
import { EventChecklist, ShownOnceDialog } from "./parts";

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
 * channels of ADR-114, offered as tiles with their marks) and the developer connections that talk
 * to it over the Bridge API, each as a card with its state and its last webhook delivery.
 */
export function ConnectionsScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useT();
  const connections = useConnections(workspaceId, botId);
  const [creating, setCreating] = useState(false);
  const icon = <Plus className="size-icon" strokeWidth={1.5} aria-hidden="true" />;

  const crumbs = useAgentCrumbs(workspaceId, botId);
  return (
    <AppShell bar={false} active="Connections" workspaceId={workspaceId} botId={botId}>
      <Page crumbs={crumbs}>
        <PageHeader title={t("connections.title")} description={t("connections.description")} />

        <section className="flex flex-col gap-4" aria-labelledby="int-channels">
          <div className="flex flex-col gap-1">
            <h2 id="int-channels" className="text-heading text-primary">
              {t("connections.channels.title")}
            </h2>
            <p className="text-body text-secondary">{t("connections.channels.subtitle")}</p>
          </div>
          <div className="wk-tiles">
            {OFFERED.map((o) => (
              <div key={o.kind} className="wk-tile">
                <ChannelMark kind={o.kind} size="lg" />
                <div className="wk-tile__body">
                  <h3 className="text-title text-primary">{t(KIND_LABEL[o.kind])}</h3>
                  <p className="text-small text-secondary">{t(o.about)}</p>
                </div>
                <div className="wk-tile__foot">
                  <Link
                    to="/w/$workspaceId/channels"
                    params={{ workspaceId }}
                    search={{ connect: o.kind, agent: botId }}
                    className={buttonClasses("primary", "compact")}
                  >
                    {t("inbox.channels.connect")}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-4" aria-labelledby="int-developers">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 id="int-developers" className="text-heading text-primary">
                {t("connections.developers.title")}
              </h2>
              <p className="text-body text-secondary">{t("connections.developers.subtitle")}</p>
            </div>
            <Button icon={icon} onClick={() => setCreating(true)}>
              {t("connections.new")}
            </Button>
          </div>
          {connections.isError ? (
            <ProblemBanner error={connections.error} />
          ) : connections.isPending ? (
            <div className="wk-connected" aria-hidden="true">
              {[0, 1].map((i) => (
                <div key={i} className="wk-tile">
                  <Skeleton className="h-9 w-9" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              ))}
            </div>
          ) : connections.data.length === 0 ? (
            <Card>
              <EmptyState title={t("connections.empty.title")} detail={t("connections.empty.detail")} />
            </Card>
          ) : (
            <div className="wk-connected">
              {connections.data.map((c) => (
                <ConnectionCard key={c.id} workspaceId={workspaceId} botId={botId} connection={c} />
              ))}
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

function ConnectionCard({
  workspaceId,
  botId,
  connection: c,
}: {
  workspaceId: string;
  botId: string;
  connection: StudioConnection;
}) {
  const { t, formatDate } = useLocale();
  const status = connectionStatus(c);
  const last = c.lastDelivery ? deliveryStatus(c.lastDelivery) : undefined;
  const tone =
    status.tone === "success"
      ? last?.tone === "error" || last?.tone === "warning"
        ? "warning"
        : "success"
      : status.tone;
  return (
    <Link
      to="/w/$workspaceId/b/$botId/connections/$connectionId"
      params={{ workspaceId, botId, connectionId: c.id }}
      className="wk-tile wk-tile--button"
    >
      <div className="flex items-start gap-3">
        <ChannelMark kind={markFor(c.name)} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          {/* bdi, not dir="auto": an Arabic name keeps its direction but stays at the card's start. */}
          <h3 className="truncate text-title text-primary">
            <bdi dir="auto">{c.name}</bdi>
          </h3>
          <p className="text-small text-secondary">{t(TARGET_LABELS[c.target])}</p>
        </div>
        <Badge tone={status.tone}>{t(status.label)}</Badge>
      </div>
      {c.webhookUrl ? (
        <span dir="ltr" className="truncate font-mono text-code-small text-secondary">
          {webhookHost(c.webhookUrl)}
        </span>
      ) : (
        <span className="text-small text-tertiary">{t("connections.none")}</span>
      )}
      <p className="flex items-center gap-2 text-small text-secondary">
        <span className="wk-dot" data-tone={tone} aria-hidden="true" />
        {c.lastDelivery && last ? (
          <>
            <span className="text-primary">{t(last.label)}</span>
            <span>{formatDate(new Date(c.lastDelivery.at), DATE_TIME)}</span>
          </>
        ) : (
          t("connections.noneYet")
        )}
      </p>
    </Link>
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
