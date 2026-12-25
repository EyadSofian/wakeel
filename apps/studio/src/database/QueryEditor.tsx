import type { DatabaseEngine, DatabaseParameter, DatabaseRows } from "@wakeel/contracts/browser";
import { Button, Field, Input, Select, Skeleton, Textarea } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { Play, Table2 } from "lucide-react";
import { useId, useState } from "react";
import { useDatabaseTables, useTryQuery } from "../api/databases";
import { ProblemBanner } from "../shell/ProblemBanner";
import { useDatabaseT } from "./copy";
import { exampleQuery, followQuery, readQuery } from "./query-model";

/**
 * Writing a query against a connected database (ADR-137 §5): the tables beside it, the values it
 * needs filled in as they are typed, and a try that shows real rows before anything is saved. Used by
 * an agent's lookup card, which has values, and by a knowledge source, which has none.
 */
export function QueryEditor({
  workspaceId,
  connectionId,
  engine,
  query,
  parameters,
  error,
  onChange,
  onRows,
}: {
  workspaceId: string;
  /** Empty until an account is chosen. */
  connectionId: string;
  engine: DatabaseEngine;
  query: string;
  /** Left out for a query that runs without anyone to fill a value. */
  parameters?: readonly DatabaseParameter[];
  error?: string | undefined;
  onChange: (query: string, parameters: DatabaseParameter[]) => void;
  /** The rows of a successful try, so a form can offer their columns. */
  onRows?: (rows: DatabaseRows) => void;
}) {
  const t = useDatabaseT();
  const withValues = parameters !== undefined;
  const current = parameters ?? [];
  const state = readQuery(query, engine, withValues);
  const [touched, setTouched] = useState(query !== "");
  const [showTables, setShowTables] = useState(false);
  // Nothing is wrong yet with a query nobody has started.
  const problem = !touched
    ? undefined
    : state.ok
      ? error
      : t(`database.problem.${state.problem}`, { name: state.name ?? "" });

  const edit = (next: string) => {
    setTouched(true);
    onChange(next, followQuery(readQuery(next, engine, withValues), current));
  };
  const setParameter = (name: string, next: DatabaseParameter) =>
    onChange(
      query,
      current.map((p) => (p.name === name ? next : p)),
    );

  return (
    <div className="flex flex-col gap-5">
      <Field
        label={t("database.query")}
        help={t(withValues ? "database.query.help" : "database.query.helpPlain")}
        {...(problem ? { error: problem } : {})}
      >
        {(p) => (
          <Textarea
            {...p}
            dir="ltr"
            rows={4}
            spellCheck={false}
            autoComplete="off"
            className="font-mono text-code-small"
            maxLength={8_000}
            placeholder={exampleQuery(engine, withValues)}
            value={query}
            onChange={(e) => edit(e.target.value)}
          />
        )}
      </Field>
      {connectionId === "" ? (
        <p className="text-small text-secondary">{t("database.connect.first")}</p>
      ) : (
        <>
          <Button
            className="self-start"
            icon={<Table2 className="size-icon" aria-hidden="true" />}
            aria-expanded={showTables}
            onClick={() => setShowTables((open) => !open)}
          >
            {t(showTables ? "database.tables.hide" : "database.tables.show")}
          </Button>
          {showTables ? <Tables workspaceId={workspaceId} connectionId={connectionId} /> : null}
        </>
      )}
      {withValues && current.length > 0 ? (
        <section aria-label={t("database.values.title")} className="flex flex-col gap-4">
          <p className="text-body font-medium text-primary">{t("database.values.title")}</p>
          {current.map((parameter) => (
            <ParameterFields key={parameter.name} parameter={parameter} set={(p) => setParameter(parameter.name, p)} />
          ))}
        </section>
      ) : null}
      {connectionId !== "" ? (
        <TryIt
          key={connectionId}
          workspaceId={workspaceId}
          connectionId={connectionId}
          query={query}
          parameters={current}
          ready={state.ok}
          {...(onRows ? { onRows } : {})}
        />
      ) : null}
    </div>
  );
}

function Tables({ workspaceId, connectionId }: { workspaceId: string; connectionId: string }) {
  const t = useDatabaseT();
  const tables = useDatabaseTables(workspaceId, connectionId, true);
  if (tables.isError) return <ProblemBanner error={tables.error} />;
  if (tables.isPending)
    return (
      <div role="status" aria-label={t("database.tables.loading")} className="flex flex-col gap-3">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    );
  if (tables.data.tables.length === 0) return <p className="text-small text-secondary">{t("database.tables.empty")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <section
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard.
        tabIndex={0}
        aria-label={t("database.tables.label")}
        className="max-h-picker-height overflow-auto rounded-md border border-hairline bg-subtle px-5 py-3"
      >
        {tables.data.tables.map((table) => (
          <details key={table.name}>
            <summary className="cursor-pointer py-2 text-small font-medium text-primary">
              <bdi dir="ltr" className="font-mono">
                {table.name}
              </bdi>
            </summary>
            <ul dir="ltr" className="flex flex-col gap-1 px-5 py-2">
              {table.columns.map((column) => (
                <li key={column.name} className="flex justify-between gap-4 font-mono text-code-small">
                  <span className="min-w-0 break-words text-primary">{column.name}</span>
                  <span className="shrink-0 text-secondary">{column.type}</span>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </section>
      {tables.data.more ? <p className="text-small text-secondary">{t("database.tables.more")}</p> : null}
    </div>
  );
}

function ParameterFields({
  parameter: p,
  set,
}: {
  parameter: DatabaseParameter;
  set: (parameter: DatabaseParameter) => void;
}) {
  const t = useDatabaseT();
  const headingId = useId();
  const fromCustomer = p.endUser !== undefined;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a nested fieldset would read both legends on every field.
    <div role="group" aria-labelledby={headingId} className="flex flex-col gap-4 rounded-md border border-hairline p-5">
      <code id={headingId} dir="ltr" className="self-start font-mono text-small font-medium text-primary">
        :{p.name}
      </code>
      <Field label={t("database.value.type")}>
        {(c) => (
          <Select
            {...c}
            value={p.type}
            onChange={(e) => set({ ...p, type: e.target.value as DatabaseParameter["type"] })}
          >
            {(["text", "number", "date", "boolean"] as const).map((type) => (
              <option key={type} value={type}>
                {t(`database.value.type.${type}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("database.value.from")}>
        {(c) => (
          <Select
            {...c}
            value={fromCustomer ? "customer" : "agent"}
            onChange={(e) => {
              const { endUser: _, ...rest } = p;
              set(e.target.value === "customer" ? { ...rest, endUser: p.name } : rest);
            }}
          >
            <option value="agent">{t("database.value.from.agent")}</option>
            <option value="customer">{t("database.value.from.customer")}</option>
          </Select>
        )}
      </Field>
      {fromCustomer ? (
        <Field label={t("database.value.field")} help={t("database.value.field.help")}>
          {(c) => (
            <Input
              {...c}
              dir="ltr"
              maxLength={100}
              value={p.endUser}
              onChange={(e) => set({ ...p, endUser: e.target.value })}
            />
          )}
        </Field>
      ) : (
        <Field label={t("database.value.description")}>
          {(c) => (
            <Input
              {...c}
              dir="auto"
              maxLength={300}
              placeholder={t("database.value.description.placeholder")}
              value={p.description}
              onChange={(e) => set({ ...p, description: e.target.value })}
            />
          )}
        </Field>
      )}
    </div>
  );
}

function TryIt({
  workspaceId,
  connectionId,
  query,
  parameters,
  ready,
  onRows,
}: {
  workspaceId: string;
  connectionId: string;
  query: string;
  parameters: readonly DatabaseParameter[];
  ready: boolean;
  onRows?: (rows: DatabaseRows) => void;
}) {
  const t = useDatabaseT();
  const run = useTryQuery(workspaceId, connectionId);
  const [samples, setSamples] = useState<Record<string, string>>({});
  const values = Object.fromEntries(parameters.map((p) => [p.name, samples[p.name]?.trim() ?? ""]));
  const filled = Object.values(values).every((v) => v !== "");
  const go = () => run.mutate({ query, parameters: [...parameters], values }, { onSuccess: (rows) => onRows?.(rows) });
  const said = run.error instanceof ApiError ? run.error.problem.detail : undefined;
  return (
    // Not a form: it sits inside one, and Enter in a sample must not save the source.
    <section aria-label={t("database.try.title")} className="flex flex-col gap-4">
      {parameters.map((p) => (
        <Field key={p.name} label={t("database.try.sample", { name: p.name })}>
          {(c) => (
            <Input
              {...c}
              dir="auto"
              maxLength={500}
              placeholder={p.type === "date" ? "2026-12-31" : undefined}
              value={samples[p.name] ?? ""}
              onChange={(e) => setSamples((s) => ({ ...s, [p.name]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (ready && filled && !run.isPending) go();
              }}
            />
          )}
        </Field>
      ))}
      <Button
        className="self-start"
        icon={<Play className="size-icon" aria-hidden="true" />}
        disabled={!ready || !filled || run.isPending}
        onClick={go}
      >
        {t(run.isPending ? "database.try.running" : "database.try")}
      </Button>
      <div aria-live="polite" className="flex flex-col gap-3">
        {run.isError ? (
          <>
            <ProblemBanner error={run.error} />
            {said ? (
              <p className="text-small text-secondary">
                {t("database.try.said")}{" "}
                <bdi dir="ltr" className="break-words font-mono text-code-small text-primary">
                  {said}
                </bdi>
              </p>
            ) : null}
          </>
        ) : null}
        {run.data ? <Rows data={run.data} /> : null}
      </div>
    </section>
  );
}

function Rows({ data }: { data: DatabaseRows }) {
  const t = useDatabaseT();
  if (data.rows.length === 0) return <p className="text-small text-secondary">{t("database.try.none")}</p>;
  return (
    <>
      <p className="text-small text-secondary">
        {data.more ? t("database.try.more") : t("database.try.rows", { count: data.rows.length })}
      </p>
      <section
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard.
        tabIndex={0}
        aria-label={t("database.try.title")}
        className="max-h-picker-height overflow-auto rounded-md border border-hairline bg-surface"
      >
        <table className="w-full border-collapse text-start text-small">
          <thead>
            <tr>
              {data.columns.map((column, i) => (
                <th
                  // biome-ignore lint/suspicious/noArrayIndexKey: a query may name two columns the same.
                  key={i}
                  scope="col"
                  className="whitespace-nowrap border-b border-hairline px-5 py-3 text-start font-medium text-secondary"
                >
                  <bdi dir="auto">{column}</bdi>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, r) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity here and are never reordered.
              <tr key={r} className="border-b border-hairline last:border-b-0">
                {row.map((cell, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: as above.
                  <td key={i} className="max-w-picker truncate px-5 py-3 text-primary">
                    <bdi dir="auto">{cell === null ? "–" : String(cell)}</bdi>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
