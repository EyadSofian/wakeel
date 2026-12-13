import type { ToolSpec } from "@wakeel/contracts/browser";
import { Field, Select } from "@wakeel/ui";
import { Table } from "lucide-react";
import { useTableSchemas } from "../../api/tables";
import { useT } from "../../i18n";
import { Section } from "./parts";

/** A table tool's table and access level. */

export function TableFields({
  workspaceId,
  botId,
  tableId,
  access,
  set,
}: {
  workspaceId: string;
  botId: string;
  tableId: string;
  access: "read" | "read_write";
  set: (p: Partial<ToolSpec>) => void;
}) {
  const t = useT();
  const tables = useTableSchemas(workspaceId, botId);
  return (
    <Section title={t("inspector.table.title")} icon={Table}>
      <Field label={t("inspector.table.title")}>
        {(c) => (
          <Select {...c} value={tableId} onChange={(e) => set({ tableId: e.target.value } as Partial<ToolSpec>)}>
            {(tables.data ?? []).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("inspector.table.access")}>
        {(c) => (
          <Select
            {...c}
            value={access}
            onChange={(e) => set({ access: e.target.value as "read" } as Partial<ToolSpec>)}
          >
            <option value="read">{t("inspector.table.read")}</option>
            <option value="read_write">{t("inspector.table.readWrite")}</option>
          </Select>
        )}
      </Field>
      <p className="text-small text-tertiary">{t("inspector.table.note")}</p>
    </Section>
  );
}
