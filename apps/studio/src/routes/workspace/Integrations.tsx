import type { IntegrationConnection } from "@wakeel/contracts/browser";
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
import { type MessageKey, useLocale, useT } from "../../i18n";
import { Menu, MenuItem } from "../../shell/Menu";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ConnectIntegrationDialog } from "./ConnectIntegrationDialog";
import { SettingsLayout } from "./SettingsLayout";

/**
 * Settings → Integrations (ADR-120 §1): the accounts this workspace connected, then the apps it can
 * connect. Connecting checks the details with the app first; nothing secret is ever shown back.
 */
export function Integrations({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const workspace = useWorkspace(workspaceId);
  const canManage = workspace.data?.permissions.includes("integration.manage") ?? false;
  const canRead = workspace.data?.permissions.includes("integration.read") ?? false;
  const list = useIntegrations(workspaceId, canRead);
  const connections = list.data?.pages.flatMap((page) => page.data) ?? [];
  const connectButton = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<{
    open: boolean;
    instance: number;
    replacing: IntegrationConnection | undefined;
  }>();
  const connect = (replacing?: IntegrationConnection) =>
    setDialog((current) => ({ open: true, instance: (current?.instance ?? 0) + 1, replacing }));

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
                      onReplace={() => connect(c)}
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
            <div className="wk-int__heading">
              <h2 id="int-gallery" className="wk-int__title">
                {t("integrations.gallery.title")}
              </h2>
              <p className="wk-int__detail">{t("integrations.gallery.detail")}</p>
            </div>
            <article className="wk-int-app">
              <AppMark size="lg" />
              <div>
                <h3 className="wk-int-app__name">{t("integrations.provider.odoo")}</h3>
                <p className="wk-int-app__about">{t("integrations.about.odoo")}</p>
              </div>
              {canManage ? (
                <Button
                  ref={connectButton}
                  icon={<Plus className="size-icon" aria-hidden="true" />}
                  onClick={() => connect()}
                >
                  {t("integrations.connect")}
                </Button>
              ) : null}
            </article>
          </section>
        </div>
      )}
      {dialog ? (
        <ConnectIntegrationDialog
          key={dialog.instance}
          open={dialog.open}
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

const SETTING_LABEL: Record<string, MessageKey> = {
  url: "integrations.setting.url",
  database: "integrations.setting.database",
  login: "integrations.setting.login",
};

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
  const t = useT();
  const { formatDate } = useLocale();
  const check = useCheckIntegration(workspaceId);
  const disconnect = useDisconnectIntegration(workspaceId);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const settings = Object.entries(c.settings).filter(([k, v]) => SETTING_LABEL[k] && typeof v === "string");
  return (
    <article className="wk-int-card" aria-labelledby={`int-${c.id}`}>
      <header className="wk-int-card__head">
        <AppMark />
        <div className="wk-int-card__who">
          <h3 id={`int-${c.id}`} className="wk-int-card__name">
            <bdi dir="auto">{c.name}</bdi>
          </h3>
          <span className="wk-int-card__provider">{t("integrations.provider.odoo")}</span>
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
            {check.isPending
              ? t("integrations.connecting", { provider: t("integrations.provider.odoo") })
              : t(`integrations.status.${c.status}` as MessageKey)}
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
            {t(c.status === "error" ? "integrations.status.error.help" : "integrations.status.expired.help")}
          </p>
        ) : null}
      </div>
      {settings.length > 0 ? (
        <dl className="wk-props">
          {settings.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>{t(SETTING_LABEL[k] as MessageKey)}</dt>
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
        description={t("integrations.disconnect.detail", { provider: t("integrations.provider.odoo") })}
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>{t("integrations.cancel")}</Button>
            <Button
              variant="danger"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate(c.id, { onSuccess: () => setConfirming(false) })}
            >
              {t("integrations.disconnect.confirm")}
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
  const t = useT();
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
