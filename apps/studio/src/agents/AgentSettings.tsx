import { useNavigate } from "@tanstack/react-router";
import { agentSecrets, type ConfigEnv, type ConfigVariableResponse } from "@wakeel/contracts/browser";
import {
  Badge,
  Banner,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  PasswordInput,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
  WidgetGrid,
} from "@wakeel/ui";
import { Download, Key, Upload } from "lucide-react";
import { type ChangeEvent, type FormEvent, useMemo, useRef, useState } from "react";
import { useWorkspace } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { agentSettingsEn } from "../i18n/messages/agent-settings";
import { agentSettingsAr } from "../i18n/messages/ar/agent-settings";
import { usePageCopy } from "../i18n/page-copy";
import { slugFrom } from "../lib/slug";
import { AppShell } from "../shell/AppShell";
import { Page, PageHeader } from "../shell/PageHeader";
import { ProblemBanner } from "../shell/ProblemBanner";
import { AgentActions } from "./AgentLayout";
import { useAgentCrumbs } from "./Breadcrumb";
import { fetchAgentExport, useAgentSecrets, useImportAgent, useSecretActions } from "./settings-api";
import { type AgentFile, exportFileName, MAX_IMPORT_BYTES, readAgentFile } from "./settings-model";
import { useAgent } from "./store";

/** This page's own words, loaded with it (ADR-102 §2). */
const useAgentSettingsT = () => usePageCopy(agentSettingsEn, agentSettingsAr);

/**
 * Agent → Settings (ADR-099 §2–3). The secrets its tools name, with a write-only value per
 * environment (test chats read `draft`, live conversations `production`), and the agent as a file:
 * download its export, or import a file as a new agent.
 */
export function AgentSettings({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const shared = useT();
  const t = useAgentSettingsT();
  const crumbs = useAgentCrumbs(workspaceId, botId);
  return (
    <AppShell bar={false} workspaceId={workspaceId} botId={botId}>
      <Page crumbs={crumbs}>
        <PageHeader
          title={shared("agentSettings.title")}
          description={t("agentSettings.description")}
          actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
        />
        <div className="flex flex-col gap-7">
          <Secrets workspaceId={workspaceId} botId={botId} />
          <WidgetGrid>
            <Export workspaceId={workspaceId} botId={botId} />
            <Import workspaceId={workspaceId} />
          </WidgetGrid>
        </div>
      </Page>
    </AppShell>
  );
}

type Pending = { action: "set" | "remove"; key: string; env: ConfigEnv };

function Secrets({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useAgentSettingsT();
  const { locale } = useLocale();
  const secrets = useAgentSecrets(workspaceId, botId);
  const canWrite = useWorkspace(workspaceId).data?.permissions.includes("secret.write") ?? false;
  const tools = useAgent((s) => s.spec.tools);
  const usedBy = useMemo(() => new Map(agentSecrets({ tools }).map((s) => [s.name, s.tools])), [tools]);
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }), [locale]);
  const rows = secrets.data ?? [];

  const cell = (row: ConfigVariableResponse, env: ConfigEnv) => {
    const state = row[env];
    return (
      <span className="flex flex-wrap items-center gap-3">
        {state.set ? (
          <Badge tone="success">
            {state.updatedAt
              ? t("agentSettings.setOn", { date: date.format(new Date(state.updatedAt)) })
              : t("agentSettings.set")}
          </Badge>
        ) : (
          <Badge>{t("agentSettings.notSet")}</Badge>
        )}
        {canWrite && row.declared ? (
          <Button size="compact" onClick={() => setPending({ action: "set", key: row.key, env })}>
            {state.set ? t("agentSettings.replace") : t("agentSettings.add")}
          </Button>
        ) : null}
        {canWrite && state.set ? (
          <Button size="compact" variant="ghost" onClick={() => setPending({ action: "remove", key: row.key, env })}>
            {t("agentSettings.remove")}
          </Button>
        ) : null}
      </span>
    );
  };

  return (
    <Card title={t("agentSettings.secrets")} icon={<Key />} flush>
      <p className="px-7 pb-5 text-small text-secondary">{t("agentSettings.secretsHelp")}</p>
      {canWrite || secrets.isPending ? null : (
        <p className="px-7 pb-5 text-small text-tertiary">{t("agentSettings.readOnly")}</p>
      )}
      {secrets.error ? (
        <div className="px-7 pb-7">
          <ProblemBanner error={secrets.error} />
        </div>
      ) : !secrets.isPending && rows.length === 0 ? (
        <EmptyState title={t("agentSettings.empty.title")} detail={t("agentSettings.empty.detail")} />
      ) : (
        <Table label={t("agentSettings.secretsTable")}>
          <THead>
            <tr>
              <Th>{t("agentSettings.col.name")}</Th>
              <Th>{t("agentSettings.col.usedBy")}</Th>
              <Th>{t("agentSettings.col.draft")}</Th>
              <Th>{t("agentSettings.col.production")}</Th>
            </tr>
          </THead>
          <tbody>
            {secrets.isPending
              ? [0, 1].map((i) => (
                  <Tr key={i} aria-hidden="true">
                    {[0, 1, 2, 3].map((j) => (
                      <Td key={j}>
                        <Skeleton className="h-3 w-11" />
                      </Td>
                    ))}
                  </Tr>
                ))
              : rows.map((row) => (
                  <Tr key={row.key}>
                    <Td>
                      <code dir="ltr" className="font-mono text-small text-primary">
                        {row.key}
                      </code>
                    </Td>
                    <Td>
                      {row.declared ? (
                        <span dir="ltr" className="text-small text-secondary">
                          {(usedBy.get(row.key) ?? []).join(", ")}
                        </span>
                      ) : (
                        <Badge tone="warning">{t("agentSettings.unused")}</Badge>
                      )}
                    </Td>
                    <Td>{cell(row, "draft")}</Td>
                    <Td>{cell(row, "production")}</Td>
                  </Tr>
                ))}
          </tbody>
        </Table>
      )}
      {pending ? (
        <SecretDialog workspaceId={workspaceId} botId={botId} pending={pending} onClose={() => setPending(undefined)} />
      ) : null}
    </Card>
  );
}

function SecretDialog({
  workspaceId,
  botId,
  pending,
  onClose,
}: {
  workspaceId: string;
  botId: string;
  pending: Pending;
  onClose: () => void;
}) {
  const t = useAgentSettingsT();
  const actions = useSecretActions(workspaceId, botId);
  // The value lives only in this dialog: it is gone when the dialog closes.
  const [value, setValue] = useState("");
  const env = t(pending.env === "draft" ? "agentSettings.env.draft" : "agentSettings.env.production");
  const mutation = pending.action === "set" ? actions.set : actions.remove;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const done = { onSuccess: onClose };
    if (pending.action === "set") actions.set.mutate({ env: pending.env, key: pending.key, value }, done);
    else actions.remove.mutate({ env: pending.env, key: pending.key }, done);
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t(pending.action === "set" ? "agentSettings.dialog.set" : "agentSettings.dialog.remove", {
        name: pending.key,
        env,
      })}
      footer={
        <>
          <Button onClick={onClose}>{t("agentSettings.dialog.cancel")}</Button>
          <Button
            type="submit"
            form="agent-secret"
            variant={pending.action === "set" ? "primary" : "danger"}
            disabled={mutation.isPending || (pending.action === "set" && value.length === 0)}
          >
            {pending.action === "set"
              ? mutation.isPending
                ? t("agentSettings.dialog.saving")
                : t("agentSettings.dialog.save")
              : mutation.isPending
                ? t("agentSettings.dialog.removing")
                : t("agentSettings.remove")}
          </Button>
        </>
      }
    >
      <form id="agent-secret" onSubmit={submit} className="flex flex-col gap-5">
        {pending.action === "set" ? (
          <Field label={t("agentSettings.dialog.value")} help={t("agentSettings.dialog.help")}>
            {(c) => (
              <PasswordInput
                {...c}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                maxLength={8000}
                dir="ltr"
                showLabel={t("agentSettings.dialog.show")}
                hideLabel={t("agentSettings.dialog.hide")}
              />
            )}
          </Field>
        ) : (
          <p className="text-body text-secondary">{t("agentSettings.dialog.removeBody")}</p>
        )}
        {mutation.isError ? <ProblemBanner error={mutation.error} /> : null}
      </form>
    </Dialog>
  );
}

function Export({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useAgentSettingsT();
  const name = useAgent((s) => s.spec.name);
  const flush = useAgent((s) => s.flush);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      // The export is the saved draft; a pending autosave would leave the last edit out.
      await flush();
      const file = await fetchAgentExport(workspaceId, botId);
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = exportFileName(slugFrom(name));
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t("agentSettings.export")} icon={<Download />}>
      <div className="flex flex-col items-start gap-5">
        <p className="text-small text-secondary">{t("agentSettings.exportHelp")}</p>
        <Button icon={<Download className="size-icon" />} onClick={() => void download()} disabled={busy}>
          {busy ? t("agentSettings.downloading") : t("agentSettings.download")}
        </Button>
        {error ? <ProblemBanner error={error} /> : null}
      </div>
    </Card>
  );
}

function Import({ workspaceId }: { workspaceId: string }) {
  const t = useAgentSettingsT();
  const navigate = useNavigate();
  const canCreate = useWorkspace(workspaceId).data?.permissions.includes("bot.create") ?? false;
  const importAgent = useImportAgent(workspaceId);
  const [read, setRead] = useState<AgentFile | undefined>(undefined);
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const picker = useRef<HTMLInputElement>(null);

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    importAgent.reset();
    setChosen(file?.name);
    if (!file) return setRead(undefined);
    const result = file.size > MAX_IMPORT_BYTES ? ({ ok: false } as const) : readAgentFile(await file.text());
    setRead(result);
    if (result.ok) setName(result.file.spec.name);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!read?.ok || !name.trim()) return;
    importAgent.mutate(
      { name: name.trim(), slug: slugFrom(name), file: read.file },
      {
        onSuccess: (made) =>
          void navigate({ to: "/w/$workspaceId/b/$botId", params: { workspaceId, botId: made.bot.id } }),
      },
    );
  };
  if (!canCreate) return null;
  return (
    <Card title={t("agentSettings.import")} icon={<Upload />}>
      <form onSubmit={submit} className="flex flex-col items-start gap-5">
        <p className="text-small text-secondary">{t("agentSettings.importHelp")}</p>
        <span className="flex flex-wrap items-center gap-4">
          <Button icon={<Upload className="size-icon" />} onClick={() => picker.current?.click()}>
            {t("agentSettings.chooseFile")}
          </Button>
          {chosen ? (
            <span dir="auto" className="truncate text-small text-secondary">
              {chosen}
            </span>
          ) : null}
          <input
            ref={picker}
            type="file"
            accept="application/json,.json"
            aria-label={t("agentSettings.chooseFile")}
            className="sr-only"
            onChange={(e) => void choose(e)}
          />
        </span>
        {read && !read.ok ? <Banner tone="error" title={t("agentSettings.badFile")} /> : null}
        {read?.ok ? (
          <>
            <p className="text-small text-secondary">
              {t("agentSettings.preview", {
                name: read.file.spec.name,
                model: read.file.spec.model.id,
                tools: read.file.spec.tools.length,
              })}
            </p>
            {read.dropped.length > 0 ? (
              <Banner
                tone="warning"
                title={t("agentSettings.dropped", { items: read.dropped.map((d) => d.name).join(", ") })}
              />
            ) : null}
            <Field label={t("agentSettings.newName")}>
              {(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} dir="auto" />}
            </Field>
            <Button type="submit" variant="primary" disabled={importAgent.isPending || !name.trim()}>
              {importAgent.isPending ? t("agentSettings.importing") : t("agentSettings.importNow")}
            </Button>
          </>
        ) : null}
        {importAgent.isError ? <ProblemBanner error={importAgent.error} /> : null}
      </form>
    </Card>
  );
}
