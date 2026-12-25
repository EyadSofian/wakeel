import {
  type CreateIntegrationRequest,
  DATABASE_PORTS,
  DatabaseEngine,
  type IntegrationConnection,
  type IntegrationProvider,
  SMTP_PORTS,
  SmtpPort,
  ZohoDataCentre,
} from "@wakeel/contracts/browser";
import { Button, buttonClasses, Dialog, Field, Input, Select } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { ExternalLink, Upload } from "lucide-react";
import { type ChangeEvent, type FormEvent, useId, useState } from "react";
import { AppMark } from "../../agents/cards/AppMark";
import { useConnectIntegration, useUpdateIntegration } from "../../api/integrations";
import { DatabaseAddress } from "../../database/DatabaseAddress";
import { DatabaseConnectionFields } from "../../database/DatabaseConnectionFields";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useIntegrationMessages, useIntegrationProviderCopy } from "./integration-provider-copy";
import "../../styles/settings.css";

/**
 * Connects an app, or replaces a connection's details (ADR-120 §1a). The builder fills what the app
 * needs; Connect checks it with the app through the platform and saves only what the app accepted.
 * The credentials are submitted only to the connection API and cleared when the form closes.
 */
export function ConnectIntegrationDialog({
  open,
  workspaceId,
  provider,
  replacing,
  onClose,
  onCloseAutoFocus,
  onConnected,
}: {
  open: boolean;
  workspaceId: string;
  provider: IntegrationProvider;
  replacing?: IntegrationConnection | undefined;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  /** Called with the new connection, so a card can pick it at once (ADR-120 §1a). */
  onConnected?: (connection: IntegrationConnection) => void;
}) {
  const t = useIntegrationMessages();
  const formId = useId();
  const { provider: providerCopy, labels } = useIntegrationProviderCopy();
  const { name, description, guide, setup } = providerCopy(provider);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState(false);
  const [fileName, setFileName] = useState("");
  const connect = useConnectIntegration(workspaceId);
  const update = useUpdateIntegration(workspaceId);
  const busy = reading || connect.isPending || update.isPending;
  const error = connect.error ?? update.error;
  const errors = fieldErrors(error);
  const [form, setForm] = useState<Record<string, string>>({
    name: replacing?.name ?? name,
    url: replacing?.settings.url ?? "",
    database: replacing?.settings.database ?? "",
    login: replacing?.settings.login ?? "",
    dataCentre: replacing?.settings.dataCentre ?? "com",
    host: replacing?.settings.host ?? "",
    engine: replacing?.settings.engine ?? "postgres",
    srv: replacing?.settings.srv ? "yes" : "",
    port: String(replacing?.settings.port ?? (provider === "database" ? DATABASE_PORTS.postgres : 465)),
    username: replacing?.settings.username ?? "",
    fromEmail: replacing?.settings.fromEmail ?? "",
    fromName: replacing?.settings.fromName ?? "",
  });
  const set = (key: string) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));
  const value = (key: string) => form[key] ?? "";

  const close = () => {
    setForm({});
    setFileName("");
    connect.reset();
    update.reset();
    onClose();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const displayName = value("name").trim();
    let body: CreateIntegrationRequest;
    switch (provider) {
      case "odoo":
        body = {
          provider,
          name: displayName,
          url: value("url"),
          database: value("database"),
          login: value("login"),
          apiKey: value("apiKey"),
        };
        break;
      case "google_sheets": {
        const file = new FormData(event.currentTarget).get("serviceAccountJson");
        if (!(file instanceof File) || file.size === 0 || file.size > 12_000) {
          setFileError(true);
          return;
        }
        setReading(true);
        try {
          body = { provider, name: displayName, serviceAccountJson: await file.text() };
        } catch {
          setFileError(true);
          return;
        } finally {
          setReading(false);
        }
        break;
      }
      case "zoho_crm":
        body = {
          provider,
          name: displayName,
          dataCentre: ZohoDataCentre.parse(value("dataCentre")),
          clientId: value("clientId"),
          clientSecret: value("clientSecret"),
          refreshToken: value("refreshToken"),
        };
        break;
      case "email":
        body = {
          provider,
          name: displayName,
          host: value("host"),
          port: SmtpPort.parse(Number(value("port"))),
          username: value("username"),
          password: value("password"),
          fromEmail: value("fromEmail").trim(),
          ...(value("fromName").trim() ? { fromName: value("fromName").trim() } : {}),
        };
        break;
      case "database":
        body = {
          provider,
          name: displayName,
          engine: DatabaseEngine.parse(value("engine")),
          host: value("host").trim(),
          port: Number(value("port")),
          srv: value("srv") === "yes",
          database: value("database"),
          username: value("username"),
          password: value("password"),
          ...(value("certificate").trim() ? { certificate: value("certificate").trim() } : {}),
        };
        break;
    }
    if (replacing) update.mutate({ connection: replacing, patch: { credentials: body } }, { onSuccess: close });
    else
      connect.mutate(body, {
        onSuccess: (connection) => {
          onConnected?.(connection);
          close();
        },
      });
  };

  const field = (key: string, label: string, opts: { secret?: boolean; placeholder?: string } = {}) => (
    <Field
      label={label}
      help={
        opts.secret
          ? provider === "odoo"
            ? t("integrations.secretNote")
            : key === "refreshToken" || key === "password"
              ? labels.secretNote
              : undefined
          : undefined
      }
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

  // Open and first for a database: without the firewall and a read-only user, connecting fails or risks too much.
  const steps = (
    <details className="wk-int-steps" open={provider === "database"}>
      <summary className="wk-int-steps__title">
        {provider === "database" ? labels.databaseSetup : setup ? labels.setupTitle : t("integrations.steps")}
      </summary>
      {setup ? (
        <>
          <p className="mt-2 text-small text-secondary">{setup}</p>
          {provider === "database" ? <DatabaseAddress workspaceId={workspaceId} /> : null}
        </>
      ) : (
        <ol>
          {([1, 2, 3, 4] as const).map((n) => (
            <li key={n}>{t(`integrations.steps.odoo.${n}`)}</li>
          ))}
        </ol>
      )}
      {guide ? (
        <a href={guide} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2">
          {t("integrations.openGuide", { provider: name })}
          <ExternalLink className="size-icon" aria-hidden="true" />
        </a>
      ) : null}
    </details>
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
          <Button type="submit" form={formId} variant="primary" disabled={busy}>
            {busy
              ? t("integrations.connecting", { provider: name })
              : t(replacing ? "integrations.saveReplace" : "integrations.connect")}
          </Button>
        </>
      }
      title={
        replacing
          ? t("integrations.replaceTitle", { name: replacing.name })
          : provider === "database"
            ? labels.databaseTitle
            : t("integrations.connectTitle", { provider: name })
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} aria-busy={busy}>
        <div className="wk-int-form">
          <div className="flex items-center gap-5">
            <AppMark provider={provider} />
            <p className="m-0 text-small text-secondary">{description}</p>
          </div>

          {provider === "database" ? steps : null}
          <Field label={t("integrations.field.name")} error={errors["name"]}>
            {(p) => <Input {...p} dir="auto" maxLength={80} value={value("name")} onChange={set("name")} required />}
          </Field>

          {provider === "odoo" && (
            <>
              {field("url", t("integrations.field.url"), { placeholder: "https://mycompany.odoo.com" })}
              <div className="wk-int-form__row">
                {field("database", t("integrations.field.database"))}
                {field("login", t("integrations.field.login"), { placeholder: "name@company.com" })}
              </div>
              {field("apiKey", t("integrations.field.apiKey"), { secret: true })}
            </>
          )}
          {provider === "google_sheets" && (
            <Field
              label={labels.keyFile}
              error={fileError ? labels.fileError : errors["serviceAccountJson"]}
              help={replacing ? labels.replaceKey : labels.secretNote}
            >
              {(props) => (
                <div className="wk-int-file">
                  <span className={`${buttonClasses("secondary")} wk-int-file__control`}>
                    <Input
                      {...props}
                      className="wk-int-file__input"
                      type="file"
                      name="serviceAccountJson"
                      accept=".json,application/json"
                      required
                      disabled={busy}
                      onChange={(event) => {
                        setFileName(event.currentTarget.files?.[0]?.name ?? "");
                        setFileError(false);
                      }}
                    />
                    <Upload className="size-icon" aria-hidden="true" />
                    <span aria-hidden="true">{labels.chooseFile}</span>
                  </span>
                  {fileName ? (
                    <bdi dir="auto" className="truncate text-small text-secondary">
                      {fileName}
                    </bdi>
                  ) : null}
                </div>
              )}
            </Field>
          )}
          {provider === "zoho_crm" && (
            <>
              <Field label={labels.region} error={errors["dataCentre"]}>
                {(props) => (
                  <Select
                    {...props}
                    dir="ltr"
                    value={value("dataCentre")}
                    onChange={(event) => {
                      const dataCentre = event.target.value;
                      setForm((current) => ({ ...current, dataCentre }));
                    }}
                  >
                    {ZohoDataCentre.options.map((region) => (
                      <option key={region} value={region}>
                        {region === "ca" ? "zohocloud.ca" : `zoho.${region}`}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="wk-int-form__row">
                {field("clientId", labels.clientId)}
                {field("clientSecret", labels.clientSecret, { secret: true })}
              </div>
              {field("refreshToken", labels.refreshToken, { secret: true })}
            </>
          )}

          {provider === "email" && (
            <>
              <div className="wk-int-form__row">
                {field("fromEmail", labels.fromEmail, { placeholder: "support@company.com" })}
                <Field label={labels.fromName} error={errors["fromName"]}>
                  {(p) => (
                    <Input {...p} dir="auto" maxLength={80} value={value("fromName")} onChange={set("fromName")} />
                  )}
                </Field>
              </div>
              <div className="wk-int-form__row">
                {field("host", labels.host, { placeholder: "smtp.company.com" })}
                <Field label={labels.port} error={errors["port"]}>
                  {(props) => (
                    <Select
                      {...props}
                      value={value("port")}
                      onChange={(event) => {
                        const port = event.target.value;
                        setForm((current) => ({ ...current, port }));
                      }}
                    >
                      {SMTP_PORTS.map((port) => (
                        <option key={port}>{port}</option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <div className="wk-int-form__row">
                {field("username", labels.username, { placeholder: "support@company.com" })}
                {field("password", labels.password, { secret: true })}
              </div>
            </>
          )}

          {provider === "database" && (
            <DatabaseConnectionFields
              form={form}
              errors={errors}
              secretNote={labels.secretNote}
              set={(patch) => setForm((current) => ({ ...current, ...patch }))}
            />
          )}

          {error && Object.keys(errors).length === 0 ? <ProblemBanner error={error} /> : null}
          {provider === "database" ? null : steps}
        </div>
      </form>
    </Dialog>
  );
}
