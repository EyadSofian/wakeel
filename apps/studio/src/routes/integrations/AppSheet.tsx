import type { IntegrationConnection } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Sheet } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import { useCheckIntegration, useDisconnectIntegration, useUpdateIntegration } from "../../api/integrations";
import { useLocale } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useIntegrationMessages, useIntegrationProviderCopy } from "../workspace/integration-provider-copy";
import { State } from "./ConnectedTable";
import { type Fact, Facts } from "./Facts";
import { APP_TONE } from "./model";

/** One connected app (ADR-120): whether it works, where it is, and what can be done to it. Never a secret. */
export function AppSheet({
  connection,
  onClose,
  ...rest
}: {
  workspaceId: string;
  connection: IntegrationConnection | undefined;
  manage: boolean;
  onReplace: (connection: IntegrationConnection) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={connection !== undefined} onOpenChange={(o) => !o && onClose()} title={connection?.name ?? ""}>
      {connection ? <Body key={connection.id} connection={connection} onClose={onClose} {...rest} /> : null}
    </Sheet>
  );
}

function Body({
  workspaceId,
  connection: c,
  manage,
  onReplace,
  onClose,
}: {
  workspaceId: string;
  connection: IntegrationConnection;
  manage: boolean;
  onReplace: (connection: IntegrationConnection) => void;
  onClose: () => void;
}) {
  const t = useIntegrationMessages();
  const s = useSettingsT();
  const { formatDate } = useLocale();
  const { provider: providerCopy, labels } = useIntegrationProviderCopy();
  const { name } = providerCopy(c.provider);
  const check = useCheckIntegration(workspaceId);
  const disconnect = useDisconnectIntegration(workspaceId);
  const update = useUpdateIntegration(workspaceId);
  const [draft, setDraft] = useState(c.name);
  const [confirming, setConfirming] = useState(false);
  const date = (iso: string) => formatDate(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  const fact = (label: string, value: unknown): Fact | undefined =>
    value === undefined ? undefined : [label, String(value), "ltr"];
  const database = c.provider === "database";
  const newName = draft.trim();
  const rename = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ connection: c, patch: { name: newName } });
  };
  const error = check.error ?? update.error;
  return (
    <div className="wk-sheet">
      <div className="wk-sheet__who">
        <AppMark provider={c.provider} size="lg" />
        <div className="wk-sheet__who-text" aria-live="polite">
          <span className="text-title text-primary">{name}</span>
          <State tone={check.isPending ? "neutral" : APP_TONE[c.status]}>
            {check.isPending ? t("integrations.connecting", { provider: name }) : t(`integrations.status.${c.status}`)}
          </State>
        </div>
      </div>
      {c.statusDetail && c.status !== "connected" ? (
        <p className="wk-hub__problem">
          {c.provider === "odoo"
            ? t(c.status === "error" ? "integrations.status.error.help" : "integrations.status.expired.help")
            : labels.checkHelp}
        </p>
      ) : null}
      {error ? <ProblemBanner error={error} /> : null}

      {manage ? (
        <div className="flex flex-wrap gap-5">
          <Button variant="primary" disabled={check.isPending} onClick={() => check.mutate(c.id)}>
            {t("integrations.action.check")}
          </Button>
          <Button
            onClick={() => {
              onClose();
              onReplace(c);
            }}
          >
            {t("integrations.action.replace")}
          </Button>
        </div>
      ) : null}

      <Facts
        facts={[
          fact(t("integrations.setting.url"), c.settings.url),
          fact(database ? labels.databaseHost : labels.host, c.settings.host),
          fact(t("integrations.setting.database"), c.settings.database),
          fact(t("integrations.setting.login"), c.settings.login),
          fact(labels.username, database ? c.settings.username : undefined),
          fact(labels.accountEmail, c.settings.accountEmail),
          fact(labels.fromEmail, c.settings.fromEmail),
          fact(labels.region, c.settings.dataCentre),
          c.lastCheckedAt ? [s("hub.checked"), date(c.lastCheckedAt)] : undefined,
          [s("hub.since"), date(c.createdAt)],
        ]}
      />

      {manage ? (
        <>
          <form className="wk-hub__rename" onSubmit={rename}>
            <Field label={t("integrations.field.name")}>
              {(p) => (
                <Input {...p} dir="auto" value={draft} maxLength={80} onChange={(e) => setDraft(e.target.value)} />
              )}
            </Field>
            <Button type="submit" disabled={update.isPending || newName === "" || newName === c.name}>
              {t("integrations.action.rename")}
            </Button>
          </form>
          <div>
            <Button variant="danger" onClick={() => setConfirming(true)}>
              {t("integrations.action.disconnect")}
            </Button>
          </div>
        </>
      ) : null}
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
              onClick={() => disconnect.mutate(c.id, { onSuccess: onClose })}
            >
              {t("integrations.action.disconnect")}
            </Button>
          </>
        }
      >
        {disconnect.isError ? <ProblemBanner error={disconnect.error} /> : null}
      </Dialog>
    </div>
  );
}
