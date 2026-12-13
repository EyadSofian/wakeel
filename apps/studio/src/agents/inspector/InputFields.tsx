import { Button, Input, Select } from "@wakeel/ui";
import { useT } from "../../i18n";
import { useIssue } from "./parts";

export type Schema = {
  type?: string;
  properties?: Record<string, { type?: string; description?: string }>;
  required?: string[];
};

/** The tool's input as a list of fields, written back as the JSON Schema subset. */
export function InputFields({
  index,
  schema,
  onChange,
}: {
  index: number;
  schema: Schema | undefined;
  onChange: (s: Record<string, unknown>) => void;
}) {
  const t = useT();
  const issue = useIssue(`tools.${index}.input`);
  const props = Object.entries(schema?.properties ?? {});
  const required = new Set(schema?.required ?? []);
  const write = (rows: { name: string; type: string; description: string; required: boolean }[]) =>
    onChange({
      type: "object",
      properties: Object.fromEntries(
        rows.map((r) => [r.name, { type: r.type, ...(r.description ? { description: r.description } : {}) }]),
      ),
      ...(rows.some((r) => r.required) ? { required: rows.filter((r) => r.required).map((r) => r.name) } : {}),
    });
  const rows = props.map(([name, p]) => ({
    name,
    type: p.type ?? "string",
    description: p.description ?? "",
    required: required.has(name),
  }));
  return (
    <div className="flex flex-col gap-4">
      <span className="text-body font-medium text-primary">{t("inspector.inputs.title")}</span>
      {issue ? <span className="text-small text-error">{issue}</span> : null}
      {rows.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place; a name is not a stable key while it is typed.
        <div key={i} className="flex flex-col gap-3 rounded-sm border border-hairline p-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              aria-label={t("inspector.inputs.name")}
              value={r.name}
              onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <Select
              aria-label={t("inspector.inputs.type")}
              value={r.type}
              onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}
            >
              <option value="string">{t("inspector.inputs.string")}</option>
              <option value="number">{t("inspector.inputs.number")}</option>
              <option value="integer">{t("inspector.inputs.integer")}</option>
              <option value="boolean">{t("inspector.inputs.boolean")}</option>
            </Select>
          </div>
          <Input
            aria-label={t("inspector.inputs.description")}
            placeholder={t("inspector.inputs.descriptionPlaceholder")}
            value={r.description}
            onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
            dir="auto"
          />
          <label className="flex items-center gap-2 text-small text-secondary">
            <input
              type="checkbox"
              className="accent-accent"
              checked={r.required}
              onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)))}
            />
            {t("inspector.inputs.required")}
          </label>
        </div>
      ))}
      <div>
        <Button
          size="compact"
          onClick={() =>
            write([...rows, { name: `field_${rows.length + 1}`, type: "string", description: "", required: false }])
          }
        >
          {t("inspector.inputs.add")}
        </Button>
      </div>
    </div>
  );
}
