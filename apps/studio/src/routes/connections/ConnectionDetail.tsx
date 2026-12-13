import { Link } from "@tanstack/react-router";
import { curlExample, SIGNATURE_CHECKS } from "@wakeel/bridge/snippets";
import type { BridgeDelivery, StudioConnection, TurnResult } from "@wakeel/contracts/browser";
import {
  Badge,
  Banner,
  Button,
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
  tabClasses,
} from "@wakeel/ui";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { fieldErrors } from "../../api/client";
import {
  type ConnectionKey,
  useConnection,
  useConnectionKeys,
  useCreateConnectionKey,
  useDeliveries,
  useFinishRotation,
  useReplay,
  useRevokeConnectionKey,
  useRotateSecret,
  useTestMessage,
  useTestWebhook,
  useUpdateConnection,
} from "../../api/connections";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { canReplay, connectionStatus, deliveryStatus, describeError, TARGET_LABELS } from "./model";
import { CodeBlock, EventChecklist, ShownOnceDialog } from "./parts";

export type ConnectionTab = "setup" | "deliveries" | "test";

const TABS: { id: ConnectionTab; label: MessageKey; to: string }[] = [
  { id: "setup", label: "connections.tab.setup", to: "/w/$workspaceId/b/$botId/connections/$connectionId" },
  {
    id: "deliveries",
    label: "connections.tab.deliveries",
    to: "/w/$workspaceId/b/$botId/connections/$connectionId/deliveries",
  },
  { id: "test", label: "connections.tab.test", to: "/w/$workspaceId/b/$botId/connections/$connectionId/test" },
];

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

/** Code, not copy: the same in every locale. */
const URL_PLACEHOLDER = "https://";
const SECRET_PREFIX = "whsec_";
const CURL_LABEL = "cURL";

interface Ids {
  workspaceId: string;
  botId: string;
  connectionId: string;
}

/**
 * One connection (design system §5.11, task 5.5): Setup, Deliveries and Test. Tabs are links, so
 * each has its own address, as in Settings.
 */
export function ConnectionDetail({ tab, ...ids }: Ids & { tab: ConnectionTab }) {
  const t = useT();
  const connection = useConnection(ids.workspaceId, ids.botId, ids.connectionId);
  const c = connection.data;
  const status = c ? connectionStatus(c) : undefined;

  const crumbs = useAgentCrumbs(ids.workspaceId, ids.botId);
  return (
    <AppShell bar={false} active="Connections" workspaceId={ids.workspaceId} botId={ids.botId}>
      <Page crumbs={crumbs}>
        <div className="flex flex-col gap-6">
          <Link
            to="/w/$workspaceId/b/$botId/connections"
            params={{ workspaceId: ids.workspaceId, botId: ids.botId }}
            className="text-body text-secondary hover:text-primary"
          >
            {t("connections.all")}
          </Link>
          <PageHeader
            title={
              c ? (
                <span className="flex items-center gap-4">
                  <span dir="auto">{c.name}</span>
                  {status ? <Badge tone={status.tone}>{t(status.label)}</Badge> : null}
                </span>
              ) : connection.isError ? (
                t("connections.detail.fallbackTitle")
              ) : (
                <Skeleton className="h-5 w-12" />
              )
            }
            description={
              c
                ? t(c.target === "draft" ? "connections.detail.runs.draft" : "connections.detail.runs.production")
                : undefined
            }
            actions={c ? <PauseButton {...ids} connection={c} /> : null}
          />
          {c?.status === "disabled" ? <DisabledBanner {...ids} connection={c} /> : null}
          {c?.status === "paused" ? (
            <Banner title={t("connections.paused.title")}>{t("connections.paused.body")}</Banner>
          ) : null}
          <nav aria-label={t("connections.detail.nav")} className="flex gap-7 border-b border-hairline">
            {TABS.map((item) => (
              <Link
                key={item.id}
                to={item.to}
                params={ids}
                aria-current={item.id === tab ? "page" : undefined}
                className={tabClasses(item.id === tab)}
              >
                {t(item.label)}
              </Link>
            ))}
          </nav>
        </div>
        {connection.isError ? (
          <div>
            <ProblemBanner error={connection.error} />
          </div>
        ) : !c ? (
          <LoadingSections />
        ) : tab === "setup" ? (
          <SetupTab {...ids} connection={c} />
        ) : tab === "deliveries" ? (
          <DeliveriesTab {...ids} />
        ) : (
          <TestTab {...ids} connection={c} />
        )}
      </Page>
    </AppShell>
  );
}

function LoadingSections() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}

function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5" aria-label={title}>
      <div className="flex items-end justify-between gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-title text-primary">{title}</h2>
          {description ? <p className="text-body text-secondary">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function PauseButton({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const t = useT();
  const update = useUpdateConnection(ids.workspaceId, ids.botId, ids.connectionId);
  if (c.status === "disabled") return null;
  return (
    <Button
      disabled={update.isPending}
      onClick={() => update.mutate({ status: c.status === "active" ? "paused" : "active" })}
    >
      {c.status === "active" ? t("connections.pause") : t("connections.resume")}
    </Button>
  );
}

function DisabledBanner({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const { t, locale } = useLocale();
  const update = useUpdateConnection(ids.workspaceId, ids.botId, ids.connectionId);
  const problem = describeError("connection_disabled", t, locale);
  return (
    <Banner tone="error" title={problem?.title ?? t("connections.disabled.fallbackTitle")}>
      <span className="flex flex-col items-start gap-4">
        <span>
          {t("connections.disabled.count", { count: c.consecutiveDead })} {problem?.fix}
        </span>
        <Button disabled={update.isPending} onClick={() => update.mutate({ status: "active" })}>
          {t("connections.turnBackOn")}
        </Button>
      </span>
    </Banner>
  );
}

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

function SetupTab({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  return (
    <div className="flex flex-col gap-10">
      <SettingsForm {...ids} connection={c} />
      <Keys {...ids} />
      <SigningSecret {...ids} connection={c} />
      <Examples />
    </div>
  );
}

function SettingsForm({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const t = useT();
  const update = useUpdateConnection(ids.workspaceId, ids.botId, ids.connectionId);
  const [name, setName] = useState(c.name);
  const [target, setTarget] = useState(c.target);
  const [webhookUrl, setWebhookUrl] = useState(c.webhookUrl ?? "");
  const [events, setEvents] = useState<string[]>(c.subscribedEvents);
  const errors = fieldErrors(update.error);
  useEffect(() => {
    setName(c.name);
    setTarget(c.target);
    setWebhookUrl(c.webhookUrl ?? "");
    setEvents(c.subscribedEvents);
  }, [c]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({
      name,
      target,
      webhookUrl: webhookUrl.trim() ? webhookUrl.trim() : null,
      subscribedEvents: events,
    } as Parameters<typeof update.mutate>[0]);
  };
  return (
    <Section title={t("connections.settings.title")} description={t("connections.settings.description")}>
      <form className="flex max-w-inspector-max flex-col gap-6" onSubmit={submit} noValidate>
        {update.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={update.error} /> : null}
        <Field label={t("connections.field.name")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("connections.field.runs")} error={errors["target"]}>
          {(p) => (
            <Select {...p} value={target} onChange={(e) => setTarget(e.target.value as "production" | "draft")}>
              <option value="production">{t(TARGET_LABELS.production)}</option>
              <option value="draft">{t(TARGET_LABELS.draft)}</option>
            </Select>
          )}
        </Field>
        <Field
          label={t("connections.field.webhook")}
          help={t("connections.field.webhook.helpEdit")}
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
        <div>
          <Button type="submit" variant="primary" disabled={update.isPending}>
            {t("connections.save")}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Keys(ids: Ids) {
  const { t, formatDate } = useLocale();
  const keys = useConnectionKeys(ids.workspaceId, ids.botId, ids.connectionId);
  const create = useCreateConnectionKey(ids.workspaceId, ids.botId, ids.connectionId);
  const [naming, setNaming] = useState(false);
  const [revoking, setRevoking] = useState<ConnectionKey>();
  const active = (keys.data ?? []).filter((k) => k.revokedAt === null);
  return (
    <Section
      title={t("connections.keys.title")}
      description={t("connections.keys.description")}
      actions={<Button onClick={() => setNaming(true)}>{t("connections.keys.new")}</Button>}
    >
      {keys.isError ? (
        <ProblemBanner error={keys.error} />
      ) : keys.data && active.length === 0 ? (
        <EmptyState title={t("connections.keys.empty.title")} detail={t("connections.keys.empty.detail")} />
      ) : (
        <Table label={t("connections.keys.title")}>
          <THead>
            <tr>
              <Th>{t("connections.col.name")}</Th>
              <Th>{t("connections.keys.col.key")}</Th>
              <Th>{t("connections.keys.col.lastUsed")}</Th>
              <Th>{t("connections.keys.col.created")}</Th>
              <Th>
                <span className="sr-only">{t("connections.col.actions")}</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {keys.isPending
              ? [0, 1].map((i) => (
                  <Tr key={i} aria-hidden="true">
                    {[0, 1, 2, 3, 4].map((col) => (
                      <Td key={col}>
                        <Skeleton className="h-3 w-12" />
                      </Td>
                    ))}
                  </Tr>
                ))
              : active.map((k) => (
                  <Tr key={k.id}>
                    <Td className="max-w-node">
                      <span className="block truncate font-medium">
                        <bdi dir="auto">{k.name}</bdi>
                      </span>
                    </Td>
                    <Td>
                      <code dir="ltr" className="text-code-small text-secondary">
                        {k.prefix}_…
                      </code>
                    </Td>
                    <Td className="text-secondary">
                      {k.lastUsedAt ? formatDate(new Date(k.lastUsedAt), DATE) : t("connections.keys.never")}
                    </Td>
                    <Td className="text-secondary">{formatDate(new Date(k.createdAt), DATE)}</Td>
                    <Td className="text-end">
                      <Button variant="ghost" size="compact" onClick={() => setRevoking(k)}>
                        {t("connections.keys.revoke")}
                      </Button>
                    </Td>
                  </Tr>
                ))}
          </tbody>
        </Table>
      )}
      <NameKeyDialog
        open={naming && !create.data}
        pending={create.isPending}
        error={create.error}
        onSubmit={(name) => create.mutate({ name })}
        onClose={() => {
          setNaming(false);
          create.reset();
        }}
      />
      <ShownOnceDialog
        open={create.data !== undefined}
        title={t("connections.keys.copyTitle")}
        label={t("connections.keys.bridgeKey")}
        value={create.data?.key}
        onClose={() => {
          setNaming(false);
          create.reset();
        }}
      />
      <RevokeKeyDialog {...ids} apiKey={revoking} onClose={() => setRevoking(undefined)} />
    </Section>
  );
}

function NameKeyDialog({
  open,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  pending: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const errors = fieldErrors(error);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setName("");
          onClose();
        }
      }}
      title={t("connections.keys.new")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("connections.cancel")}
          </Button>
          <Button type="submit" form="key-form" variant="primary" size="large" disabled={pending}>
            {t("connections.keys.create")}
          </Button>
        </>
      }
    >
      <form
        id="key-form"
        className="flex flex-col gap-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(name);
        }}
      >
        {error && Object.keys(errors).length === 0 ? <ProblemBanner error={error} /> : null}
        <Field label={t("connections.field.name")} help={t("connections.keys.name.help")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}

function RevokeKeyDialog({
  apiKey,
  onClose,
  ...ids
}: Ids & { apiKey: ConnectionKey | undefined; onClose: () => void }) {
  const t = useT();
  const revoke = useRevokeConnectionKey(ids.workspaceId, ids.botId, ids.connectionId);
  return (
    <Dialog
      open={apiKey !== undefined}
      onOpenChange={(o) => {
        if (!o) {
          revoke.reset();
          onClose();
        }
      }}
      title={t("connections.keys.revoke.title", { name: apiKey?.name ?? "" })}
      description={t("connections.keys.revoke.description")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("connections.cancel")}
          </Button>
          <Button
            variant="danger"
            size="large"
            disabled={revoke.isPending}
            onClick={() => apiKey && revoke.mutate(apiKey.id, { onSuccess: onClose })}
          >
            {t("connections.keys.revoke.confirm")}
          </Button>
        </>
      }
    >
      {revoke.isError ? (
        <ProblemBanner error={revoke.error} />
      ) : (
        <span className="sr-only">{t("connections.keys.revoke.sr")}</span>
      )}
    </Dialog>
  );
}

function SigningSecret({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const t = useT();
  const rotate = useRotateSecret(ids.workspaceId, ids.botId, ids.connectionId);
  const finish = useFinishRotation(ids.workspaceId, ids.botId, ids.connectionId);
  const rotating = c.signingSecrets.length > 1;
  return (
    <Section
      title={t("connections.secret.title")}
      description={t("connections.secret.description")}
      actions={
        <span className="flex gap-4">
          {rotating ? (
            <Button disabled={finish.isPending} onClick={() => finish.mutate()}>
              {t("connections.secret.finish")}
            </Button>
          ) : null}
          <Button disabled={rotate.isPending} onClick={() => rotate.mutate()}>
            {t("connections.secret.rotate")}
          </Button>
        </span>
      }
    >
      {rotate.isError ? <ProblemBanner error={rotate.error} /> : null}
      {finish.isError ? <ProblemBanner error={finish.error} /> : null}
      <ul className="flex flex-col gap-3">
        {c.signingSecrets.map((s, i) => (
          <li key={s.last4} className="flex items-center gap-4">
            <code dir="ltr" className="font-mono text-code-small text-primary">
              {SECRET_PREFIX}…{s.last4}
            </code>
            <span className="text-small text-secondary">
              {i === 0 ? t("connections.secret.current") : t("connections.secret.previous")}
            </span>
          </li>
        ))}
      </ul>
      {rotating ? <p className="text-body text-secondary">{t("connections.secret.rotating")}</p> : null}
      <ShownOnceDialog
        open={rotate.data !== undefined}
        title={t("connections.secret.copyNew")}
        label={t("connections.secret.title")}
        value={rotate.data?.signingSecret}
        onClose={() => rotate.reset()}
      />
    </Section>
  );
}

function Examples() {
  const t = useT();
  const [language, setLanguage] = useState<(typeof SIGNATURE_CHECKS)[number]["id"]>("node");
  const check = SIGNATURE_CHECKS.find((s) => s.id === language) ?? SIGNATURE_CHECKS[0];
  return (
    <Section title={t("connections.examples.title")} description={t("connections.examples.description")}>
      <CodeBlock label={CURL_LABEL} code={curlExample({ apiBaseUrl: window.location.origin })} />
      <div className="flex flex-col gap-4">
        <div
          role="tablist"
          aria-label={t("connections.examples.signatureTabs")}
          className="flex gap-6 border-b border-hairline"
        >
          {SIGNATURE_CHECKS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === language}
              className={tabClasses(s.id === language)}
              onClick={() => setLanguage(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <CodeBlock label={t("connections.examples.signatureIn", { language: check.label })} code={check.code} />
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Deliveries                                                          */
/* ------------------------------------------------------------------ */

function DeliveriesTab(ids: Ids) {
  const t = useT();
  const [filter, setFilter] = useState<"all" | "dead">("all");
  const deliveries = useDeliveries(ids.workspaceId, ids.botId, ids.connectionId, filter);
  const replay = useReplay(ids.workspaceId, ids.botId, ids.connectionId);
  return (
    <Section
      title={t("connections.deliveries.title")}
      description={t("connections.deliveries.description")}
      actions={
        <div role="tablist" aria-label={t("connections.deliveries.filter")} className="flex gap-6">
          {(["all", "dead"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={f === filter}
              className={tabClasses(f === filter)}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? t("connections.deliveries.filter.all") : t("connections.deliveries.filter.dead")}
            </button>
          ))}
        </div>
      }
    >
      {replay.isError ? <ProblemBanner error={replay.error} /> : null}
      {deliveries.isError ? (
        <ProblemBanner error={deliveries.error} />
      ) : deliveries.data && deliveries.data.length === 0 ? (
        <EmptyState
          title={
            filter === "dead"
              ? t("connections.deliveries.empty.dead.title")
              : t("connections.deliveries.empty.all.title")
          }
          detail={
            filter === "dead"
              ? t("connections.deliveries.empty.dead.detail")
              : t("connections.deliveries.empty.all.detail")
          }
        />
      ) : (
        <Table label={t("connections.deliveries.title")}>
          <THead>
            <tr>
              <Th>{t("connections.deliveries.col.event")}</Th>
              <Th>{t("connections.deliveries.col.conversation")}</Th>
              <Th>{t("connections.col.status")}</Th>
              <Th>{t("connections.deliveries.col.attempts")}</Th>
              <Th>{t("connections.deliveries.col.response")}</Th>
              <Th>{t("connections.deliveries.col.problem")}</Th>
              <Th>
                <span className="sr-only">{t("connections.col.actions")}</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {deliveries.isPending
              ? [0, 1, 2].map((i) => (
                  <Tr key={i} aria-hidden="true">
                    {[0, 1, 2, 3, 4, 5, 6].map((col) => (
                      <Td key={col}>
                        <Skeleton className="h-3 w-11" />
                      </Td>
                    ))}
                  </Tr>
                ))
              : (deliveries.data ?? []).map((d) => (
                  <DeliveryRow
                    key={d.eventId}
                    delivery={d}
                    onReplay={() => replay.mutate(d.eventId)}
                    pending={replay.isPending}
                  />
                ))}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

function DeliveryRow({
  delivery: d,
  onReplay,
  pending,
}: {
  delivery: BridgeDelivery;
  onReplay: () => void;
  pending: boolean;
}) {
  const { t, formatDate, locale } = useLocale();
  const status = deliveryStatus(d);
  const problem = describeError(d.error, t, locale);
  return (
    <Tr>
      <Td>
        <code dir="ltr" className="font-mono text-code-small text-primary">
          {d.eventType}
        </code>
        {d.seq !== undefined ? <span className="ms-3 text-small text-tertiary">#{d.seq}</span> : null}
      </Td>
      <Td>
        <code dir="ltr" className="font-mono text-code-small text-secondary">
          {d.conversationId ? `${d.conversationId.slice(0, 10)}…` : t("connections.deliveries.test")}
        </code>
      </Td>
      <Td>
        <Badge tone={status.tone}>{t(status.label)}</Badge>
      </Td>
      <Td className="text-secondary">
        {d.attempt}
        {d.status === "pending" && d.nextAttemptAt ? (
          <span className="block text-small text-tertiary">
            {t("connections.deliveries.next", { when: formatDate(new Date(d.nextAttemptAt), DATE_TIME) })}
          </span>
        ) : null}
      </Td>
      <Td className="text-secondary">{d.responseStatus ?? "—"}</Td>
      <Td className="max-w-node text-secondary">
        {problem ? (
          <span className="block truncate" title={problem.fix || problem.title}>
            {problem.title}
          </span>
        ) : (
          "—"
        )}
      </Td>
      <Td className="text-end">
        {canReplay(d) ? (
          <Button variant="ghost" size="compact" disabled={pending} onClick={onReplay}>
            {t("connections.deliveries.sendAgain")}
          </Button>
        ) : null}
      </Td>
    </Tr>
  );
}

/* ------------------------------------------------------------------ */
/* Test                                                                */
/* ------------------------------------------------------------------ */

function TestTab({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const { t, formatNumber, locale } = useLocale();
  const test = useTestWebhook(ids.workspaceId, ids.botId, ids.connectionId);
  const message = useTestMessage(ids.workspaceId, ids.botId, ids.connectionId);
  const [text, setText] = useState("");
  const result = test.data;
  const problem = describeError(result?.error, t, locale);
  return (
    <div className="flex flex-col gap-10">
      <Section
        title={t("connections.test.title")}
        description={t("connections.test.description")}
        actions={
          <Button disabled={test.isPending || !c.webhookUrl} onClick={() => test.mutate()}>
            {t("connections.test.send")}
          </Button>
        }
      >
        {!c.webhookUrl ? <p className="text-body text-secondary">{t("connections.test.needsWebhook")}</p> : null}
        {test.isError ? <ProblemBanner error={test.error} /> : null}
        {result ? (
          result.delivered ? (
            <Banner tone="success" title={t("connections.test.accepted.title")}>
              {t("connections.test.accepted.body", {
                status: result.statusCode ?? "",
                ms: formatNumber(result.durationMs, { useGrouping: false }),
              })}
            </Banner>
          ) : (
            <Banner tone="error" title={problem?.title ?? t("connections.test.failed.title")}>
              {result.statusCode ? `${t("connections.test.answered", { status: result.statusCode })} ` : ""}
              {problem?.fix}
            </Banner>
          )
        ) : null}
      </Section>
      <Section title={t("connections.message.title")} description={t("connections.message.description")}>
        <form
          className="flex max-w-inspector-max items-end gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) message.mutate(text.trim());
          }}
        >
          <div className="flex-1">
            <Field label={t("connections.message.field")}>
              {(p) => <Input {...p} dir="auto" value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
          </div>
          <Button type="submit" disabled={message.isPending || !text.trim()}>
            {t("connections.message.send")}
          </Button>
        </form>
        {message.isError ? <ProblemBanner error={message.error} /> : null}
        {message.data ? <Replies result={message.data} /> : null}
      </Section>
    </div>
  );
}

function Replies({ result }: { result: TurnResult }) {
  const t = useT();
  if (result.messages.length === 0)
    return (
      <p className="text-body text-secondary">
        {result.status === "handed_off" ? t("connections.message.noReplyHandedOff") : t("connections.message.noReply")}
      </p>
    );
  return (
    <ul className="flex flex-col gap-3" aria-label={t("connections.message.replies")}>
      {result.messages.map((m) => (
        <li
          key={m.id}
          className="max-w-inspector-max rounded-md bg-subtle px-5 py-3 text-content text-primary"
          dir="auto"
        >
          {m.payload.type === "text" ? m.payload.text : `[${m.payload.type}]`}
        </li>
      ))}
    </ul>
  );
}
