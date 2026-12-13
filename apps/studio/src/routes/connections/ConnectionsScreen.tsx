import { Link } from "@tanstack/react-router";
import { BRIDGE_EVENT_TYPES, type StudioConnection } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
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
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { fieldErrors } from "../../api/client";
import { useConnections, useCreateConnection } from "../../api/connections";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { connectionStatus, deliveryStatus, TARGET_LABELS, webhookHost } from "./model";
import { EventChecklist, ShownOnceDialog } from "./parts";

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
/** A URL scheme, not copy: the same in every locale. */
const URL_PLACEHOLDER = "https://";

/**
 * Connections (design system §5.11, task 5.5): the bridges that talk to this bot, each with its
 * status and the result of its last webhook delivery.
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
        <PageHeader
          title={t("connections.title")}
          description={t("connections.description")}
          actions={
            <Button variant="primary" icon={icon} onClick={() => setCreating(true)}>
              {t("connections.new")}
            </Button>
          }
        />
        {connections.isError ? (
          <div>
            <ProblemBanner error={connections.error} />
          </div>
        ) : connections.data && connections.data.length === 0 ? (
          <Card>
            <EmptyState title={t("connections.empty.title")} detail={t("connections.empty.detail")} />
          </Card>
        ) : (
          <Table label={t("connections.table")}>
            <THead>
              <tr>
                <Th>{t("connections.col.name")}</Th>
                <Th>{t("connections.col.runs")}</Th>
                <Th>{t("connections.col.webhook")}</Th>
                <Th>{t("connections.col.status")}</Th>
                <Th>{t("connections.col.lastDelivery")}</Th>
              </tr>
            </THead>
            <tbody>
              {connections.isPending
                ? [0, 1, 2].map((i) => (
                    <Tr key={i} aria-hidden="true">
                      {[0, 1, 2, 3, 4].map((c) => (
                        <Td key={c}>
                          <Skeleton className="h-3 w-12" />
                        </Td>
                      ))}
                    </Tr>
                  ))
                : (connections.data ?? []).map((c) => (
                    <ConnectionRow key={c.id} workspaceId={workspaceId} botId={botId} connection={c} />
                  ))}
            </tbody>
          </Table>
        )}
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

function ConnectionRow({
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
  return (
    <Tr>
      <Td className="max-w-node">
        <Link
          to="/w/$workspaceId/b/$botId/connections/$connectionId"
          params={{ workspaceId, botId, connectionId: c.id }}
          className="block truncate font-medium text-primary hover:underline"
        >
          {/* bdi, not dir="auto": an Arabic name keeps its direction but stays at the column's start. */}
          <bdi dir="auto">{c.name}</bdi>
        </Link>
      </Td>
      <Td className="text-secondary">{t(TARGET_LABELS[c.target])}</Td>
      <Td className="max-w-node">
        {c.webhookUrl ? (
          <span dir="ltr" className="block truncate font-mono text-code-small text-secondary">
            {webhookHost(c.webhookUrl)}
          </span>
        ) : (
          <span className="text-tertiary">{t("connections.none")}</span>
        )}
      </Td>
      <Td>
        <Badge tone={status.tone}>{t(status.label)}</Badge>
      </Td>
      <Td className="text-secondary">
        {c.lastDelivery && last ? (
          <span className="flex items-center gap-3">
            <Badge tone={last.tone}>{t(last.label)}</Badge>
            <span>{formatDate(new Date(c.lastDelivery.at), DATE_TIME)}</span>
          </span>
        ) : (
          t("connections.noneYet")
        )}
      </Td>
    </Tr>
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
