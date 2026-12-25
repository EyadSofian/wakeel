import type { DatabaseRows, IntegrationConnection, KbSyncSchedule } from "@wakeel/contracts/browser";
import { Banner, Button, Field, Input, Select, Skeleton } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useIntegrations } from "../api/integrations";
import { ConnectIntegrationDialog } from "../routes/workspace/ConnectIntegrationDialog";
import { ProblemBanner } from "../shell/ProblemBanner";
import { useDatabaseT } from "./copy";
import { QueryEditor } from "./QueryEditor";
import { type DatabaseSourceDraft, suggestColumns } from "./source-model";

const SCHEDULES = [
  ["1 hour", "database.source.schedule.hour"],
  ["1 day", "database.source.schedule.day"],
  ["7 days", "database.source.schedule.week"],
  ["", "database.source.schedule.never"],
] as const;

/** Rows as knowledge (ADR-137 §4): an account, a query, the two columns that matter and how often. */
export function DatabaseSourceFields({
  workspaceId,
  draft,
  onChange,
}: {
  workspaceId: string;
  draft: DatabaseSourceDraft;
  onChange: (patch: Partial<DatabaseSourceDraft>) => void;
}) {
  const t = useDatabaseT();
  const integrations = useIntegrations(workspaceId);
  const [connecting, setConnecting] = useState(false);
  const [columns, setColumns] = useState<string[]>([]);
  const accounts = (integrations.data?.pages.flatMap((p) => p.data) ?? []).filter((c) => c.provider === "database");
  const choose = (account: IntegrationConnection | undefined) => {
    setColumns([]);
    onChange({ connectionId: account?.id ?? "", engine: account?.settings.engine ?? "postgres" });
  };
  const rowsArrived = (rows: DatabaseRows) => {
    setColumns(rows.columns);
    onChange(suggestColumns(rows.columns, draft));
  };

  const column = (key: "keyColumn" | "titleColumn", label: string, help: string) => (
    <Field label={label} help={help}>
      {(p) =>
        columns.length > 0 ? (
          <Select {...p} value={draft[key]} onChange={(e) => onChange({ [key]: e.target.value })}>
            {columns.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        ) : (
          <Input
            {...p}
            dir="ltr"
            maxLength={120}
            value={draft[key]}
            onChange={(e) => onChange({ [key]: e.target.value })}
            required
          />
        )
      }
    </Field>
  );

  const connectButton = (
    <Button
      className="self-start"
      variant={accounts.length === 0 ? "primary" : "ghost"}
      icon={<Plus className="size-icon" aria-hidden="true" />}
      onClick={() => setConnecting(true)}
    >
      {t("database.source.connect")}
    </Button>
  );

  return (
    <>
      <p className="text-small text-secondary">{t("database.source.note")}</p>
      {integrations.isError ? (
        <ProblemBanner error={integrations.error} />
      ) : integrations.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : accounts.length === 0 ? (
        <Banner tone="info" title={t("database.source.none")}>
          {connectButton}
        </Banner>
      ) : (
        <>
          <Field label={t("database.source.name")}>
            {(p) => (
              <Input
                {...p}
                dir="auto"
                maxLength={120}
                value={draft.name}
                onChange={(e) => onChange({ name: e.target.value })}
                required
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <Field label={t("database.source.account")}>
              {(p) => (
                <Select
                  {...p}
                  value={draft.connectionId}
                  onChange={(e) => choose(accounts.find((a) => a.id === e.target.value))}
                >
                  <option value="">{t("database.source.choose")}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {connectButton}
          </div>
          <QueryEditor
            workspaceId={workspaceId}
            connectionId={draft.connectionId}
            engine={draft.engine}
            query={draft.query}
            onChange={(query) => {
              setColumns([]);
              onChange({ query });
            }}
            onRows={rowsArrived}
          />
          <div className="grid grid-cols-2 gap-5">
            {column("keyColumn", t("database.source.keyColumn"), t("database.source.keyColumn.help"))}
            {column("titleColumn", t("database.source.titleColumn"), t("database.source.titleColumn.help"))}
            <Field label={t("database.source.schedule")}>
              {(p) => (
                <Select
                  {...p}
                  value={draft.schedule ?? ""}
                  onChange={(e) => onChange({ schedule: (e.target.value || null) as KbSyncSchedule })}
                >
                  {SCHEDULES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t("database.source.maxRows")}>
              {(p) => (
                <Select
                  {...p}
                  value={String(draft.maxRows)}
                  onChange={(e) => onChange({ maxRows: Number(e.target.value) })}
                >
                  {[100, 500, 1_000, 2_500, 5_000].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </>
      )}
      <ConnectIntegrationDialog
        open={connecting}
        workspaceId={workspaceId}
        provider="database"
        onClose={() => setConnecting(false)}
        onCloseAutoFocus={() => undefined}
        onConnected={choose}
      />
    </>
  );
}
