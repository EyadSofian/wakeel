import type { IntegrationConnection, IntegrationProvider } from "@wakeel/contracts/browser";
import { Button, buttonClasses, Dialog, EmptyState, Field, Input, Skeleton } from "@wakeel/ui";
import { MoreHorizontal, Plus } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import {
  useCheckIntegration,
  useDisconnectIntegration,
  useIntegrations,
  useUpdateIntegration,
} from "../../api/integrations";
import { useWorkspace } from "../../api/queries";
import { useLocale } from "../../i18n";
import { Menu, MenuItem } from "../../shell/Menu";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ConnectIntegrationDialog } from "./ConnectIntegrationDialog";
import { integrationProviders, useIntegrationMessages, useIntegrationProviderCopy } from "./integration-provider-copy";
import { SettingsLayout } from "./SettingsLayout";

/**
 * Settings → Integrations (ADR-120 §1): the accounts this workspace connected, then the apps it can
 * connect. Connecting checks the details with the app first; nothing secret is ever shown back.
 */
export function Integrations({ workspaceId }: { workspaceId: string }) {
  const t = useIntegrationMessages();
  const { provider: providerCopy } = useIntegrationProviderCopy();
  const workspace = useWorkspace(workspaceId);
  const canManage = workspace.data?.permissions.includes("integration.manage") ?? false;
  const canRead = workspace.data?.permissions.includes("integration.read") ?? false;
  const list = useIntegrations(workspaceId, canRead);
  const connections = list.data?.pages.flatMap((page) => page.data) ?? [];
  const connectButton = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<{
    open: boolean;
    instance: number;
    provider: IntegrationProvider;
    replacing: IntegrationConnection | undefined;
  }>();
  const connect = (provider: IntegrationProvider, replacing?: IntegrationConnection) =>
    setDialog((current) => ({ open: true, instance: (current?.instance ?? 0) + 1, provider, replacing }));

  return (
    <SettingsLayout workspaceId={workspaceId} tab="integrations">
      {workspace.isError ? (
        <ProblemBanner error={workspace.error} />
      ) : workspace.data && !canRead ? (
        <EmptyState title={t("integrations.forbidden.title")} detail={t("integrations.forbidden.detail")} />
      ) : (
        <div className="wk-int">
          {list.isError ? <ProblemBanner error={list.error} /> : null}
          {list.isPending ? (
            <ul className="wk-int__grid" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <li key={i}>
                  <Skeleton className="h-12 w-full" />
                </li>
              ))}
            </ul>
          ) : connections.length > 0 ? (
            <section className="wk-int__section" aria-labelledby="int-connected">
              <h2 id="int-connected" className="wk-int__title">
                {t("integrations.connected.title")}
              </h2>
              <ul className="wk-int__grid">
                {connections.map((c) => (
                  <li key={c.id}>
                    <ConnectionCard
                      workspaceId={workspaceId}
                      connection={c}
                      canManage={canManage}
                      onReplace={() => connect(c.provider, c)}
                    />
                  </li>
                ))}
              </ul>
              {list.hasNextPage ? (
                <div>
                  <Button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                    {t("integrations.loadMore")}
                  </Button>
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="wk-int__section" aria-labelledby="int-gallery">
            <h2 id="int-gallery" className="wk-int__title">
              {t("integrations.gallery.title")}
            </h2>
            {integrationProviders.map((provider) => {
              const { name, description } = providerCopy(provider);
              return (
                <article className="wk-int-app" key={provider} aria-label={name}>
                  <AppMark provider={provider} size="lg" />
                  <div>
                    <h3 className="wk-int-app__name">{name}</h3>
                    <p className="wk-int-app__about">{description}</p>
                  </div>
                  {canManage ? (
                    <Button
                      icon={<Plus className="size-icon" aria-hidden="true" />}
                      onClick={(event) => {
                        connectButton.current = event.currentTarget;
                        connect(provider);
                      }}
                    >
                      {t("integrations.connect")}
                    </Button>
                  ) : null}
                </article>
              );
            })}
          </section>
        </div>
      )}
      {dialog ? (
        <ConnectIntegrationDialog
          key={dialog.instance}
          open={dialog.open}
          provider={dialog.provider}
          workspaceId={workspaceId}
          replacing={dialog.replacing}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            connectButton.current?.focus();
          }}
          onClose={() => setDialog({ ...dialog, open: false })}
        />
      ) : null}
    </SettingsLayout>
  );
}

function ConnectionCard({
  workspaceId,
  connection: c,
  canManage,
  onReplace,
}: {
  workspaceId: string;
  connection: IntegrationConnection;
  canManage: boolean;
  onReplace: () => void;
}) {
  const t = useIntegrationMessages();
  const { provider: providerCopy, labels } = useIntegrationProviderCopy();
  const { name } = providerCopy(c.provider);
  const { formatDate } = useLocale();
  const check = useCheckIntegration(workspaceId);
  const disconnect = useDisconnectIntegration(workspaceId);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const settings = [
    [t("integrations.setting.url"), c.settings.url],
    [t("integrations.setting.database"), c.settings.database],
    [t("integrations.setting.login"), c.settings.login],
    [labels.accountEmail, c.settings.accountEmail],
    [labels.region, c.settings.dataCentre],
    [labels.fromEmail, c.settings.fromEmail],
    [c.provider === "database" ? labels.databaseHost : labels.host, c.settings.host],
    [labels.username, c.provider === "database" ? c.settings.username : undefined],
  ].filter(([, value]) => value !== undefined);
  return (
    <article className="wk-int-card" aria-labelledby={`int-${c.id}`}>
      <header className="wk-int-card__head">
        <AppMark provider={c.provider} />
        <div className="wk-int-card__who">
          <h3 id={`int-${c.id}`} className="wk-int-card__name">
            <bdi dir="auto">{c.name}</bdi>
          </h3>
          <span className="wk-int-card__provider">{name}</span>
        </div>
        {canManage ? (
          <Menu
            label={t("integrations.actions")}
            align="end"
            triggerClassName={buttonClasses("ghost", "compact")}
            trigger={<MoreHorizontal className="size-icon" aria-hidden="true" />}
          >
            {(close) => (
              <>
                <MenuItem
                  onSelect={() => {
                    close();
                    check.mutate(c.id);
                  }}
                >
                  {t("integrations.action.check")}
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    close();
                    onReplace();
                  }}
                >
                  {t("integrations.action.replace")}
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    close();
                    setRenaming(true);
                  }}
                >
                  {t("integrations.action.rename")}
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    close();
                    setConfirming(true);
                  }}
                >
                  {t("integrations.action.disconnect")}
                </MenuItem>
              </>
            )}
          </Menu>
        ) : null}
      </header>
      <div className="flex flex-col gap-2">
        <span className="wk-int-status" data-status={c.status} aria-live="polite">
          <span className="wk-int-status__label">
            {check.isPending ? t("integrations.connecting", { provider: name }) : t(`integrations.status.${c.status}`)}
          </span>
          {c.lastCheckedAt && !check.isPending ? (
            <span>
              ·{" "}
              {t("integrations.checkedAt", {
                when: formatDate(new Date(c.lastCheckedAt), { dateStyle: "medium", timeStyle: "short" }),
              })}
            </span>
          ) : null}
        </span>
        {c.statusDetail && c.status !== "connected" ? (
          <p className="wk-int-card__problem">
            {c.provider === "odoo"
              ? t(c.status === "error" ? "integrations.status.error.help" : "integrations.status.expired.help")
              : labels.checkHelp}
          </p>
        ) : null}
      </div>
      {settings.length > 0 ? (
        <dl className="wk-props">
          {settings.map(([label, v]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd>
                <bdi dir="ltr" className="truncate" title={String(v)}>
                  {String(v)}
                </bdi>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {check.isError ? <ProblemBanner error={check.error} /> : null}
      <RenameDialog workspaceId={workspaceId} connection={c} open={renaming} onClose={() => setRenaming(false)} />
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("integrations.disconnect.title", { name: c.name })}
        description={
          c.provider === "zoho_crm" ? labels.revoke : t("integrations.disconnect.detail", { provider: name })
        }
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>{t("integrations.cancel")}</Button>
            <Button
              variant="danger"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate(c.id, { onSuccess: () => setConfirming(false) })}
            >
              {t("integrations.action.disconnect")}
            </Button>
          </>
        }
      >
        {disconnect.isError ? (
          <div className="p-7">
            <ProblemBanner error={disconnect.error} />
          </div>
        ) : null}
      </Dialog>
    </article>
  );
}

function RenameDialog({
  workspaceId,
  connection,
  open,
  onClose,
}: {
  workspaceId: string;
  connection: IntegrationConnection;
  open: boolean;
  onClose: () => void;
}) {
  const t = useIntegrationMessages();
  const update = useUpdateIntegration(workspaceId);
  const [name, setName] = useState(connection.name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ connection, patch: { name: name.trim() } }, { onSuccess: onClose });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("integrations.rename.title")}
      footer={
        <>
          <Button onClick={onClose}>{t("integrations.cancel")}</Button>
          <Button
            type="submit"
            form={`int-rename-${connection.id}`}
            variant="primary"
            disabled={update.isPending || name.trim() === ""}
          >
            {t("integrations.rename.save")}
          </Button>
        </>
      }
    >
      <form id={`int-rename-${connection.id}`} className="wk-int-form" onSubmit={submit}>
        <Field label={t("integrations.field.name")}>
          {(p) => <Input {...p} dir="auto" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
        </Field>
        {update.isError ? <ProblemBanner error={update.error} /> : null}
      </form>
    </Dialog>
  );
}
