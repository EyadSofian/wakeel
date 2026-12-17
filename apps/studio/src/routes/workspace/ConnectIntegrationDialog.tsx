import type { CreateIntegrationRequest, IntegrationConnection } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { ExternalLink } from "lucide-react";
import { type ChangeEvent, type FormEvent, useState } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import { useConnectIntegration, useUpdateIntegration } from "../../api/integrations";
import { type MessageKey, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";

/**
 * Connects an app, or replaces a connection's details (ADR-120 §1a). The builder fills what the app
 * needs; Connect checks it with the app through the platform and saves only what the app accepted.
 * Secrets are typed into password fields, sent once and never shown again.
 */
export function ConnectIntegrationDialog({
  open,
  workspaceId,
  replacing,
  onClose,
  onCloseAutoFocus,
}: {
  open: boolean;
  workspaceId: string;
  replacing?: IntegrationConnection | undefined;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useT();
  const connect = useConnectIntegration(workspaceId);
  const update = useUpdateIntegration(workspaceId);
  const busy = connect.isPending || update.isPending;
  const error = connect.error ?? update.error;
  const errors = fieldErrors(error);
  const name = t("integrations.provider.odoo");
  const [form, setForm] = useState<Record<string, string>>({
    name: replacing?.name ?? name,
    url: replacing?.settings.url ?? "",
    database: replacing?.settings.database ?? "",
    login: replacing?.settings.login ?? "",
  });
  const set = (key: string) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));
  const value = (key: string) => form[key] ?? "";

  const close = () => {
    setForm((current) => ({ ...current, apiKey: "" }));
    connect.reset();
    update.reset();
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: CreateIntegrationRequest = {
      provider: "odoo",
      name: value("name").trim(),
      url: value("url").trim(),
      database: value("database").trim(),
      login: value("login").trim(),
      apiKey: value("apiKey").trim(),
    };
    if (replacing) update.mutate({ connection: replacing, patch: { credentials: body } }, { onSuccess: close });
    else connect.mutate(body, { onSuccess: close });
  };

  const field = (
    key: string,
    label: MessageKey,
    opts: { secret?: boolean; help?: MessageKey; placeholder?: string } = {},
  ) => (
    <Field
      label={t(label)}
      help={opts.secret ? t("integrations.secretNote") : opts.help ? t(opts.help) : undefined}
      error={errors[key]}
    >
      {(p) => (
        <Input
          {...p}
          dir="ltr"
          type={opts.secret ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          placeholder={opts.placeholder}
          value={value(key)}
          onChange={set(key)}
          required
        />
      )}
    </Field>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !busy && close()}
      scrollBody
      solidSurface
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            {t("integrations.cancel")}
          </Button>
          <Button type="submit" form="int-connect-form" variant="primary" disabled={busy}>
            {busy
              ? t("integrations.connecting", { provider: name })
              : t(replacing ? "integrations.saveReplace" : "integrations.save")}
          </Button>
        </>
      }
      title={
        replacing
          ? t("integrations.replaceTitle", { name: replacing.name })
          : t("integrations.connectTitle", { provider: name })
      }
    >
      <form id="int-connect-form" onSubmit={submit} aria-busy={busy}>
        <div className="wk-int-form">
          <div className="flex items-center gap-5">
            <AppMark />
            <p className="m-0 text-small text-secondary">{t("integrations.about.odoo")}</p>
          </div>

          <Field label={t("integrations.field.name")} help={t("integrations.field.name.help")} error={errors["name"]}>
            {(p) => <Input {...p} dir="auto" maxLength={80} value={value("name")} onChange={set("name")} required />}
          </Field>

          {field("url", "integrations.field.url", { placeholder: "https://mycompany.odoo.com" })}
          <div className="wk-int-form__row">
            {field("database", "integrations.field.database")}
            {field("login", "integrations.field.login", { placeholder: "name@company.com" })}
          </div>
          {field("apiKey", "integrations.field.apiKey", { secret: true })}

          {error && Object.keys(errors).length === 0 ? <ProblemBanner error={error} /> : null}
          <details className="wk-int-steps">
            <summary className="wk-int-steps__title">{t("integrations.steps")}</summary>
            <ol>
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{t(`integrations.steps.odoo.${n}` as MessageKey)}</li>
              ))}
            </ol>
            <a
              href="https://www.odoo.com/documentation/18.0/developer/reference/external_api.html#api-keys"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2"
            >
              {t("integrations.openGuide", { provider: name })}
              <ExternalLink className="size-icon" aria-hidden="true" />
            </a>
          </details>
        </div>
      </form>
    </Dialog>
  );
}
