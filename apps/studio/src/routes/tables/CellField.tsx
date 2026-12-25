// One column's input in the row editor: a select for booleans and enums, a text area for JSON, else a text field.
import type { Column } from "@wakeel/contracts/browser";
import { Field, Input, Select, Textarea } from "@wakeel/ui";
import { type TablesKey, useTablesT } from "./copy";

const BOOLEAN_LABEL: Record<"true" | "false", TablesKey> = {
  true: "tables.grid.true",
  false: "tables.grid.false",
};

export function CellField({
  column,
  value,
  change,
  focus,
}: {
  column: Column;
  value: string;
  change(text: string): void;
  focus: boolean;
}) {
  const t = useTablesT();
  return (
    <Field label={column.name}>
      {(props) =>
        column.type === "boolean" || column.type === "enum" ? (
          <Select
            {...props}
            autoFocus={focus}
            value={value}
            required={column.required}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">{t("tables.grid.empty")}</option>
            {column.type === "boolean"
              ? (["true", "false"] as const).map((option) => (
                  <option key={option} value={option}>
                    {t(BOOLEAN_LABEL[option])}
                  </option>
                ))
              : (column.enumValues ?? []).map((option) => <option key={option}>{option}</option>)}
          </Select>
        ) : column.type === "json" ? (
          <Textarea
            {...props}
            dir="auto"
            rows={3}
            autoFocus={focus}
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        ) : (
          <Input
            {...props}
            dir="auto"
            autoFocus={focus}
            value={value}
            required={column.required}
            onChange={(e) => change(e.target.value)}
          />
        )
      }
    </Field>
  );
}
