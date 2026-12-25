import type { Column, Json } from "@wakeel/contracts/browser";
import { Button, Field, Input, Select } from "@wakeel/ui";
import { useState } from "react";
import { type TablesKey, useTablesT } from "./copy";
import { parseCell } from "./value";

type Operator = { id: string; labelKey: TablesKey };

const equality: readonly Operator[] = [
  { id: "eq", labelKey: "tables.filter.eq" },
  { id: "ne", labelKey: "tables.filter.ne" },
  { id: "isNull", labelKey: "tables.filter.isNull" },
];

function allowed(column: Column | undefined): readonly Operator[] {
  if (column?.type === "string" || column?.type === "enum")
    return [
      ...equality,
      { id: "contains", labelKey: "tables.filter.contains" },
      { id: "startsWith", labelKey: "tables.filter.startsWith" },
    ];
  if (column?.type === "number" || column?.type === "date")
    return [...equality, { id: "gt", labelKey: "tables.filter.gt" }, { id: "lt", labelKey: "tables.filter.lt" }];
  return equality;
}

export function TableFilter({
  columns,
  onApply,
}: {
  columns: Column[];
  onApply(input: { search?: string; where?: Json }): void;
}) {
  const t = useTablesT();
  const [search, setSearch] = useState("");
  const [columnId, setColumnId] = useState("");
  const [operator, setOperator] = useState("eq");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const column = columns.find((item) => item.id === columnId);
  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const where = column
            ? {
                [column.name]: {
                  [operator]: operator === "isNull" ? true : parseCell({ ...column, required: true }, value, t),
                },
              }
            : undefined;
          onApply({ ...(search.trim() ? { search: search.trim() } : {}), ...(where ? { where } : {}) });
          setError("");
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : t("tables.filter.invalid"));
        }
      }}
    >
      <Field label={t("tables.filter.search")}>
        {(props) => (
          <Input {...props} dir="auto" maxLength={500} value={search} onChange={(e) => setSearch(e.target.value)} />
        )}
      </Field>
      <Field label={t("tables.filter.column")}>
        {(props) => (
          <Select
            {...props}
            value={columnId}
            onChange={(e) => {
              setColumnId(e.target.value);
              setOperator("eq");
              setValue("");
            }}
          >
            <option value="">{t("tables.filter.allRows")}</option>
            {columns.map((col) => (
              <option key={col.id} value={col.id}>
                {col.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {column && (
        <>
          <Field label={t("tables.filter.operator")}>
            {(props) => (
              <Select {...props} value={operator} onChange={(e) => setOperator(e.target.value)}>
                {allowed(column).map((op) => (
                  <option key={op.id} value={op.id}>
                    {t(op.labelKey)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {operator !== "isNull" && (
            <Field label={t("tables.filter.value")}>
              {(props) => (
                <Input {...props} dir="auto" required value={value} onChange={(e) => setValue(e.target.value)} />
              )}
            </Field>
          )}
        </>
      )}
      <Button type="submit">{t("tables.filter.apply")}</Button>
      <Button
        onClick={() => {
          setColumnId("");
          setSearch("");
          setValue("");
          setError("");
          onApply({});
        }}
      >
        {t("tables.filter.clear")}
      </Button>
      {error && (
        <p className="text-small text-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
