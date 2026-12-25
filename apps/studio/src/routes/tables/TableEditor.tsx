import { useMutation } from "@tanstack/react-query";
import { type Column, ColumnType, newElementId, type TableSchema } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { type TablesKey, useTablesT } from "./copy";

type Definition = Omit<TableSchema, "id">;
type Current = TableSchema & { revision: string };
const newColumn = (): Column => ({
  id: newElementId("col"),
  name: "",
  type: "string",
  required: false,
  unique: false,
  searchable: false,
});
const identifier = "[A-Za-z_][A-Za-z0-9_]{0,47}";
const TYPE_LABEL: Record<ColumnType, TablesKey> = {
  string: "tables.type.string",
  number: "tables.type.number",
  boolean: "tables.type.boolean",
  date: "tables.type.date",
  enum: "tables.type.enum",
  json: "tables.type.json",
};
const FLAGS = [
  { flag: "required", labelKey: "tables.flag.required" },
  { flag: "unique", labelKey: "tables.flag.unique" },
  { flag: "searchable", labelKey: "tables.flag.searchable" },
] as const satisfies readonly { flag: string; labelKey: TablesKey }[];

export function TableEditor({
  path,
  table,
  column,
  close,
  saved,
}: {
  path: string;
  table?: Current;
  column?: Column;
  close(): void;
  saved(): void;
}) {
  const t = useTablesT();
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [name, setName] = useState(table?.name ?? "");
  const [draft, setDraft] = useState(column ?? newColumn);
  const [choices, setChoices] = useState(column?.enumValues?.join("\n") ?? "");
  const change = (patch: Partial<Column>) => setDraft((previous) => ({ ...previous, ...patch }));
  const mutation = useMutation({
    mutationFn: async (remove: boolean) => {
      const { enumValues: _old, ...rest } = draft;
      const next =
        draft.type === "enum"
          ? {
              ...rest,
              enumValues: choices
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : rest;
      const columns = table
        ? column
          ? table.columns.flatMap((old) => (old.id === column.id ? (remove ? [] : [next]) : [old]))
          : [...table.columns, next]
        : [next];
      const body: Definition = { name, columns };
      return table
        ? api("PATCH", `${path}/${table.id}`, body, { "if-match": table.revision })
        : api("POST", path, body);
    },
    onSuccess: saved,
  });
  const title = t(!table ? "tables.editor.newTable" : column ? "tables.editor.editColumn" : "tables.editor.addColumn");
  return (
    <Dialog
      open
      title={title}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      footer={
        <>
          {column && (
            <Button
              onClick={() => {
                if (confirmRemoval) mutation.mutate(true);
                else setConfirmRemoval(true);
              }}
              disabled={mutation.isPending || table?.columns.length === 1}
            >
              {confirmRemoval ? t("tables.editor.confirmDelete") : t("tables.editor.deleteColumn")}
            </Button>
          )}
          <Button onClick={close}>{t("tables.cancel")}</Button>
          <Button variant="primary" type="submit" form="table-editor" disabled={mutation.isPending}>
            {table ? t("tables.save") : t("tables.editor.create")}
          </Button>
        </>
      }
    >
      <form
        id="table-editor"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(false);
        }}
      >
        {mutation.isError && <ProblemBanner error={mutation.error} />}
        {confirmRemoval && <p role="status">{t("tables.editor.deleteWarning")}</p>}
        {!table && (
          <Field label={t("tables.editor.tableName")}>
            {(props) => (
              <Input
                {...props}
                pattern={identifier}
                maxLength={48}
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
        )}
        <Field label={t("tables.editor.columnName")}>
          {(props) => (
            <Input
              {...props}
              pattern={identifier}
              maxLength={48}
              required
              value={draft.name}
              onChange={(event) => change({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("tables.editor.type")}>
          {(props) => (
            <Select
              {...props}
              value={draft.type}
              onChange={(event) => change({ type: ColumnType.parse(event.target.value) })}
            >
              {ColumnType.options.map((type) => (
                <option key={type} value={type}>
                  {t(TYPE_LABEL[type])}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {draft.type === "enum" && (
          <Field label={t("tables.editor.options")} help={t("tables.editor.optionsHelp")}>
            {(props) => (
              <Textarea
                {...props}
                rows={3}
                dir="auto"
                required
                value={choices}
                onChange={(event) => setChoices(event.target.value)}
              />
            )}
          </Field>
        )}
        <div className="flex flex-wrap gap-4">
          {FLAGS.map(({ flag, labelKey }) => (
            <label key={flag} className="flex items-center gap-2 text-small">
              <input type="checkbox" checked={draft[flag]} onChange={(e) => change({ [flag]: e.target.checked })} />
              {t(labelKey)}
            </label>
          ))}
        </div>
      </form>
    </Dialog>
  );
}
