import { z } from "zod";
import { DisplayName, WorkspaceCardId } from "./common";
import { checkJsonSchema, validateJson } from "./json-schema";

const SettingName = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
export const WorkspaceCardSettings = z.array(SettingName).max(20);
export const WorkspaceCardValues = z.record(SettingName, z.union([z.string().max(1000), z.number(), z.boolean()]));
export const WorkspaceCardOutput = z.record(z.string(), z.unknown()).superRefine((schema, ctx) => {
  for (const issue of checkJsonSchema(schema)) {
    ctx.addIssue({ code: "custom", message: issue.message, path: issue.path ? issue.path.split(".") : [] });
  }
});
export const WorkspaceCardBinding = z.strictObject({
  id: WorkspaceCardId,
  version: z.int().positive(),
  label: DisplayName,
  output: WorkspaceCardOutput,
  settings: WorkspaceCardSettings,
  values: WorkspaceCardValues,
});
export type WorkspaceCardBinding = z.infer<typeof WorkspaceCardBinding>;
export const WorkspaceCardRunRef = WorkspaceCardBinding.pick({ id: true, version: true, label: true });
export type WorkspaceCardRunRef = z.infer<typeof WorkspaceCardRunRef>;

export function cardSettingsIssues(
  input: Record<string, unknown>,
  settings: readonly string[],
  values?: WorkspaceCardBinding["values"],
): string[] {
  const issues: string[] = [];
  const properties = (input["properties"] ?? {}) as Record<string, Record<string, unknown>>;
  if (new Set(settings).size !== settings.length) issues.push("List each setting once.");
  for (const name of settings) {
    const spec = Object.hasOwn(properties, name) ? properties[name] : undefined;
    if (!spec || !["string", "number", "integer", "boolean"].includes(String(spec["type"]))) {
      issues.push(`Use a declared text, number or boolean input for "${name}".`);
    } else if (values && (!Object.hasOwn(values, name) || validateJson(spec, values[name]).length > 0)) {
      issues.push(`Set "${name}" to a value that matches its input type.`);
    }
  }
  if (values && Object.keys(values).some((name) => !settings.includes(name))) {
    issues.push("Only declared settings can be configured.");
  }
  return issues;
}

/** Configured fields are injected by the runtime, so they cannot be written by the model. */
export function cardInputSchema(input: Record<string, unknown>, settings: readonly string[]): Record<string, unknown> {
  const properties = Object.entries((input["properties"] ?? {}) as Record<string, unknown>);
  const required = Array.isArray(input["required"]) ? (input["required"] as string[]) : [];
  return {
    ...input,
    properties: Object.fromEntries(properties.filter(([name]) => !settings.includes(name))),
    required: required.filter((name) => !settings.includes(name)),
  };
}
