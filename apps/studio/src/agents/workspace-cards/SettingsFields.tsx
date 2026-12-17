import type { WorkspaceCardValues } from "@wakeel/contracts/browser";
import { Field, Input, Select } from "@wakeel/ui";
import type { z } from "zod";
import { useT } from "../../i18n";

type Values = z.infer<typeof WorkspaceCardValues>;

export function SettingsFields({
  fields,
  schema,
  values,
  onChange,
}: {
  fields: readonly string[];
  schema: Record<string, unknown>;
  values: Values;
  onChange: (values: Values) => void;
}) {
  const t = useT();
  const properties = schema["properties"] as Record<string, { type?: string; description?: string }> | undefined;
  return fields.map((name) => {
    const definition = properties?.[name];
    const write = (value: string | number | boolean | undefined) => {
      const next = { ...values };
      if (value === undefined) delete next[name];
      else next[name] = value;
      onChange(next);
    };
    return (
      <Field
        key={name}
        label={name}
        help={definition?.description ? <bdi dir="auto">{definition.description}</bdi> : undefined}
      >
        {(attrs) =>
          definition?.type === "boolean" ? (
            <Select
              {...attrs}
              value={String(values[name] ?? "")}
              onChange={(e) => write(e.target.value ? e.target.value === "true" : undefined)}
            >
              <option value="" />
              <option value="true">{t("cards.yes")}</option>
              <option value="false">{t("cards.no")}</option>
            </Select>
          ) : (
            <Input
              {...attrs}
              type={definition?.type === "integer" || definition?.type === "number" ? "number" : "text"}
              step={definition?.type === "number" ? "any" : undefined}
              dir="auto"
              value={String(values[name] ?? "")}
              onChange={(e) =>
                write(
                  e.target.type === "number"
                    ? e.target.value === ""
                      ? undefined
                      : e.target.valueAsNumber
                    : e.target.value,
                )
              }
            />
          )
        }
      </Field>
    );
  });
}
