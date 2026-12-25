import {
  CONNECTOR_ACTIONS,
  CONNECTOR_FIXED,
  type ConnectorToolSpec,
  connectorActionWrites,
  connectorInputSchema,
  type DatabaseParameter,
  type ToolSpec,
  ZohoModule,
} from "@wakeel/contracts/browser";
import { Banner, Button, Field, Input, Select } from "@wakeel/ui";
import { Plug, Plus } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { useIntegrations } from "../../api/integrations";
import { QueryEditor } from "../../database/QueryEditor";
import type { IntegrationMessageKey as MessageKey } from "../../i18n/messages/integrations";
import { ConnectIntegrationDialog } from "../../routes/workspace/ConnectIntegrationDialog";
import { useIntegrationMessages, useIntegrationProviderCopy } from "../../routes/workspace/integration-provider-copy";
import { AppMark } from "../cards/AppMark";
import { Section, useIssue } from "./parts";

/** Pinned values typed as a comma list in the form. */
const LIST_KEYS = new Set(["fields", "searchFields", "writableFields", "columns"]);
const HELP: Partial<Record<string, MessageKey>> = {
  model: "inspector.connector.help.model",
  spreadsheetId: "inspector.connector.help.spreadsheetId",
  range: "inspector.connector.help.range",
  columns: "inspector.connector.help.columns",
  recordId: "inspector.connector.help.recordId",
  recipient: "inspector.connector.help.recipient",
  timeZone: "inspector.connector.help.timeZone",
};

/** A pasted Google Sheets address becomes its id; anything else is kept as typed. */
export function sheetIdFrom(value: string): string {
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(value);
  return m?.[1] ?? value.trim();
}

const splitList = (v: string) =>
  v
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * A connector card's settings (ADR-120 §1a, §2): the account it uses, with Connect in place when
 * there is none, the action, and the values the builder pins. The model's inputs follow from them,
 * so the builder never writes a schema for an app action.
 */
export function ConnectorFields({
  workspaceId,
  index,
  tool,
  set,
}: {
  workspaceId: string;
  index: number;
  tool: z.input<typeof ConnectorToolSpec>;
  set: (p: Partial<ToolSpec>) => void;
}) {
  const t = useIntegrationMessages();
  const integrations = useIntegrations(workspaceId);
  const [connecting, setConnecting] = useState(false);
  const connectionIssue = useIssue(`tools.${index}.connectionId`);
  const actionIssue = useIssue(`tools.${index}.action`);
  const fixedIssue = useIssue(`tools.${index}.fixed`);
  const provider = tool.connector;
  const name = useIntegrationProviderCopy().provider(provider).name;
  const accounts = (integrations.data?.pages.flatMap((p) => p.data) ?? []).filter((c) => c.provider === provider);
  const fixed = (tool.fixed ?? {}) as Record<string, unknown>;
  const schema = (CONNECTOR_FIXED[provider] as Record<string, { shape: Record<string, unknown> }>)[tool.action];
  // The query and its values have an editor of their own (ADR-137 §5).
  const isQuery = tool.action === "query_database";
  const keys = (schema ? Object.keys(schema.shape) : []).filter((k) => !isQuery || k === "limit");
  const account = accounts.find((a) => a.id === tool.connectionId);

  const apply = (action: string, nextFixed: Record<string, unknown>) =>
    set({
      action,
      fixed: nextFixed,
      input: connectorInputSchema(provider, action, nextFixed),
    } as Partial<ToolSpec>);
  const setFixed = (key: string, value: unknown) => {
    const next = { ...fixed };
    if (value === "" || (Array.isArray(value) && value.length === 0)) delete next[key];
    else next[key] = value;
    apply(tool.action, next);
  };

  return (
    <Section title={t("inspector.connector.title")} icon={Plug} actions={<AppMark provider={provider} />}>
      <div className="flex flex-col gap-5">
        {accounts.length === 0 && !integrations.isPending ? (
          <Banner
            tone="info"
            title={isQuery ? t("inspector.connector.noDatabase") : t("inspector.connector.none", { provider: name })}
          >
            <Button
              variant="primary"
              icon={<Plus className="size-icon" aria-hidden="true" />}
              onClick={() => setConnecting(true)}
            >
              {t("inspector.connector.connect")}
            </Button>
          </Banner>
        ) : (
          <Field
            label={t("inspector.connector.account")}
            help={t("inspector.connector.accountHelp")}
            error={connectionIssue}
          >
            {(c) => (
              <div className="flex flex-col gap-2">
                <Select
                  {...c}
                  className="w-full"
                  value={tool.connectionId}
                  onChange={(e) => set({ connectionId: e.target.value } as Partial<ToolSpec>)}
                >
                  <option value="">{t("inspector.connector.choose")}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
                <Button
                  className="self-start"
                  variant="ghost"
                  icon={<Plus className="size-icon" aria-hidden="true" />}
                  onClick={() => setConnecting(true)}
                >
                  {t("inspector.connector.connect")}
                </Button>
              </div>
            )}
          </Field>
        )}
        {CONNECTOR_ACTIONS[provider].length > 1 ? (
          <Field label={t("inspector.connector.action")} error={actionIssue}>
            {(c) => (
              <Select
                {...c}
                value={tool.action}
                onChange={(e) => {
                  const action = e.target.value;
                  const keep = (CONNECTOR_FIXED[provider] as Record<string, { shape: Record<string, unknown> }>)[
                    action
                  ];
                  const carried = Object.fromEntries(
                    Object.entries(fixed).filter(([k]) => (keep ? k in keep.shape : false)),
                  );
                  set({ approval: connectorActionWrites(action) ? "confirm" : "never" } as Partial<ToolSpec>);
                  apply(action, carried);
                }}
              >
                {CONNECTOR_ACTIONS[provider].map((a) => (
                  <option key={a} value={a}>
                    {t(`inspector.connector.action.${a}` as MessageKey)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        {isQuery ? (
          <QueryEditor
            workspaceId={workspaceId}
            connectionId={account?.id ?? ""}
            engine={account?.settings.engine ?? "postgres"}
            query={String(fixed["query"] ?? "")}
            error={fixedIssue}
            parameters={(fixed["parameters"] ?? []) as DatabaseParameter[]}
            onChange={(query, parameters) => apply(tool.action, { ...fixed, query, parameters })}
          />
        ) : null}
        {keys.map((key) => {
          const label = t(`inspector.connector.fixed.${key}` as MessageKey);
          const help = HELP[key] ? t(HELP[key]) : LIST_KEYS.has(key) ? t("inspector.connector.listHelp") : undefined;
          const value = fixed[key];
          if (key === "module")
            return (
              <Field key={key} label={label}>
                {(c) => (
                  <Select {...c} value={String(value ?? "Leads")} onChange={(e) => setFixed(key, e.target.value)}>
                    {ZohoModule.options.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </Select>
                )}
              </Field>
            );
          if (key === "recipient")
            return (
              <Field key={key} label={label} {...(help && value === "given" ? { help } : {})}>
                {(c) => (
                  <Select {...c} value={String(value ?? "user")} onChange={(e) => setFixed(key, e.target.value)}>
                    <option value="user">{t("inspector.connector.recipient.user")}</option>
                    <option value="given">{t("inspector.connector.recipient.given")}</option>
                  </Select>
                )}
              </Field>
            );
          if (key === "minutes")
            return (
              <Field key={key} label={label}>
                {(c) => (
                  <Select {...c} value={String(value ?? 60)} onChange={(e) => setFixed(key, Number(e.target.value))}>
                    {[15, 30, 45, 60, 90, 120, 180].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </Select>
                )}
              </Field>
            );
          if (key === "limit")
            return (
              <Field key={key} label={label}>
                {(c) => (
                  <Select {...c} value={String(value ?? 5)} onChange={(e) => setFixed(key, Number(e.target.value))}>
                    {[1, 3, 5, 10, 20, 50].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </Select>
                )}
              </Field>
            );
          return (
            <Field key={key} label={label} {...(help ? { help } : {})}>
              {(c) => (
                <Input
                  {...c}
                  dir={key === "columns" || key === "matchColumn" ? "auto" : "ltr"}
                  value={Array.isArray(value) ? value.join(", ") : String(value ?? "")}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (LIST_KEYS.has(key)) setFixed(key, splitList(raw));
                    else if (key === "spreadsheetId") setFixed(key, sheetIdFrom(raw));
                    else setFixed(key, raw);
                  }}
                />
              )}
            </Field>
          );
        })}
        {fixedIssue && !isQuery ? <p className="text-small text-error">{fixedIssue}</p> : null}
        {connectorActionWrites(tool.action) ? (
          <p className="text-small text-secondary">
            {provider === "email"
              ? t("inspector.connector.sends")
              : t("inspector.connector.writes", { provider: name })}
          </p>
        ) : null}
      </div>
      <ConnectIntegrationDialog
        open={connecting}
        workspaceId={workspaceId}
        provider={provider}
        onClose={() => setConnecting(false)}
        onCloseAutoFocus={() => undefined}
        onConnected={(connection) => set({ connectionId: connection.id } as Partial<ToolSpec>)}
      />
    </Section>
  );
}
