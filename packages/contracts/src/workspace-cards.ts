import { z } from "zod";
import { HttpToolSpec, McpToolSpec } from "./agent-spec";
import { DisplayName, Json, WorkspaceCardId } from "./common";
import { validateJson } from "./json-schema";
import { cardSettingsIssues, WorkspaceCardOutput, WorkspaceCardSettings } from "./workspace-card-fields";

export const WorkspaceCardTool = z.discriminatedUnion("kind", [HttpToolSpec, McpToolSpec]);
export type WorkspaceCardTool = z.infer<typeof WorkspaceCardTool>;

export function workspaceCardInput(tool: WorkspaceCardTool): Record<string, unknown> {
  return tool.kind === "http" ? tool.input : (tool.pinned[0]?.inputSchema ?? {});
}

export const WorkspaceCardDefinition = z
  .strictObject({
    label: DisplayName,
    tool: WorkspaceCardTool,
    output: WorkspaceCardOutput,
    settings: WorkspaceCardSettings.default([]),
  })
  .superRefine(({ tool, settings }, ctx) => {
    if (tool.card !== undefined || (tool.kind === "http" && tool.bind !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["tool"], message: "Define an unbound HTTP or MCP tool." });
    }
    for (const [name, value] of Object.entries(tool.headers)) {
      if (name.toLowerCase() === "idempotency-key")
        ctx.addIssue({
          code: "custom",
          path: ["tool", "headers", name],
          message: "The runtime sets the idempotency key.",
        });
      if (typeof value === "string" || "endUser" in value) {
        ctx.addIssue({ code: "custom", path: ["tool", "headers", name], message: "Use a workspace secret reference." });
      }
    }
    if (tool.kind === "mcp" && (tool.allow.length !== 1 || tool.pinned.length !== 1)) {
      ctx.addIssue({ code: "custom", path: ["tool", "allow"], message: "Select one pinned MCP tool." });
    }
    if ((tool.kind === "mcp" || tool.method !== "GET") && tool.approval !== "always") {
      ctx.addIssue({
        code: "custom",
        path: ["tool", "approval"],
        message: "Require approval for a tool that may write.",
      });
    }
    for (const message of cardSettingsIssues(workspaceCardInput(tool), settings)) {
      ctx.addIssue({ code: "custom", path: ["settings"], message });
    }
  });
export type WorkspaceCardDefinition = z.infer<typeof WorkspaceCardDefinition>;

export const WorkspaceCardTest = z
  .strictObject({
    definition: WorkspaceCardDefinition,
    input: z.record(z.string(), Json),
    result: Json,
  })
  .superRefine(({ definition, input, result }, ctx) => {
    for (const [key, schema, value] of [
      ["input", workspaceCardInput(definition.tool), input],
      ["result", definition.output, result],
    ] as const) {
      for (const issue of validateJson(schema, value)) {
        ctx.addIssue({
          code: "custom",
          path: issue.path ? [key, ...issue.path.split(".")] : [key],
          message: issue.message,
        });
      }
    }
  });
export type WorkspaceCardTest = z.infer<typeof WorkspaceCardTest>;

export const WorkspaceCardVersion = z.strictObject({
  id: WorkspaceCardId,
  version: z.int().positive(),
  definition: WorkspaceCardDefinition,
  publishedAt: z.iso.datetime(),
});
export type WorkspaceCardVersion = z.infer<typeof WorkspaceCardVersion>;

export const PublishWorkspaceCard = z.strictObject({
  previous: z.object({ id: WorkspaceCardId, version: z.int().positive() }).optional(),
  fixture: WorkspaceCardTest,
});

export const WorkspaceCardLiveTest = z
  .strictObject({
    definition: WorkspaceCardDefinition,
    input: z.record(z.string(), Json),
  })
  .superRefine(({ definition, input }, ctx) => {
    if (definition.tool.kind !== "http" || definition.tool.method !== "GET" || definition.tool.approval !== "never") {
      ctx.addIssue({
        code: "custom",
        path: ["definition", "tool"],
        message: "Use fixture testing for tools that may write.",
      });
    }
    for (const issue of validateJson(workspaceCardInput(definition.tool), input)) {
      ctx.addIssue({
        code: "custom",
        path: issue.path ? ["input", ...issue.path.split(".")] : ["input"],
        message: issue.message,
      });
    }
  });
export type WorkspaceCardLiveTest = z.infer<typeof WorkspaceCardLiveTest>;
