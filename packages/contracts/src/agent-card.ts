import { z } from "zod";
import { CodeToolSpec, HttpToolSpec, McpToolSpec, ToolName } from "./agent-spec";
import { AgentCardId, IsoDateTime } from "./common";

/**
 * Cards (ADR-116): a card is a tool an agent can have, packaged with a name, a category, a form
 * for its settings and a statement of what it needs permission for. The library ships ready cards;
 * a workspace makes its own from an HTTP API, an MCP tool or a piece of sandboxed code, and groups
 * them into packs. A card is only ever a template for a tool of the AgentSpec: nothing about a card
 * runs outside the existing tool kinds, so it inherits their isolation, egress and approval rules.
 */

export const CARD_CATEGORIES = [
  "inbox_crm",
  "voice",
  "media",
  "documents",
  "ai_knowledge",
  "apps_data",
  "utilities",
] as const;
export const CardCategory = z.enum(CARD_CATEGORIES);
export type CardCategory = z.infer<typeof CardCategory>;

/**
 * What a card must be allowed to do, stated by its maker and shown to whoever adds it. The platform
 * does not widen a tool's powers because a card says so: this is the maker's disclosure, checked
 * against the tool when the card is saved (an HTTP card needs `network`, a code card `runs_code`).
 */
export const CARD_PERMISSIONS = ["network", "reads_secrets", "runs_code", "writes_crm", "sends_messages"] as const;
export const CardPermission = z.enum(CARD_PERMISSIONS);
export type CardPermission = z.infer<typeof CardPermission>;

/** One field a card shows in its settings or reports as a result (Runs shows the result fields). */
export const CardField = z.object({
  name: z.string().regex(/^[a-z][A-Za-z0-9_]{0,47}$/, "Use letters and digits, starting with a lower-case letter"),
  label: z.string().trim().min(1).max(60),
  type: z.enum(["text", "number", "boolean", "choice", "file"]),
  description: z.string().trim().max(300).optional(),
  choices: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
});
export type CardField = z.infer<typeof CardField>;

/** The kinds of tool a workspace can package as a card. */
const CardTool = z.union([HttpToolSpec, McpToolSpec, CodeToolSpec]);

export const CardManifest = z
  .object({
    manifestVersion: z.literal(1),
    /** The name the tool gets when the card is added; the builder may rename it. */
    name: ToolName,
    title: z.string().trim().min(2).max(60),
    titleAr: z.string().trim().min(2).max(60).optional(),
    description: z.string().trim().min(10).max(1000),
    category: CardCategory,
    /** A name for a group of cards that ship together (a pack). */
    pack: z.string().trim().min(2).max(60).nullable().default(null),
    /** What a person fills in; for an HTTP or code card these are the tool's input fields. */
    inputs: z.array(CardField).max(30).default([]),
    /** What the card returns, as Runs and the editor show it. */
    outputs: z.array(CardField).max(30).default([]),
    permissions: z.array(CardPermission).max(5).default([]),
    tool: CardTool,
  })
  .superRefine((m, ctx) => {
    const needs = (p: CardPermission, why: string) => {
      if (!m.permissions.includes(p)) ctx.addIssue({ code: "custom", path: ["permissions"], message: why });
    };
    if (m.tool.kind === "http" || m.tool.kind === "mcp")
      needs("network", "A card that calls a service needs the network permission");
    if (m.tool.kind === "code") needs("runs_code", "A card that runs code needs the runs-code permission");
    const names = new Set<string>();
    for (const f of [...m.inputs, ...m.outputs]) {
      if (f.type === "choice" && (f.choices?.length ?? 0) === 0)
        ctx.addIssue({ code: "custom", path: ["inputs"], message: `Give “${f.label}” at least one choice` });
    }
    for (const f of m.inputs) {
      if (names.has(f.name))
        ctx.addIssue({ code: "custom", path: ["inputs"], message: `Two inputs are called “${f.name}”` });
      names.add(f.name);
    }
  });
export type CardManifest = z.infer<typeof CardManifest>;

export const CardStatus = z.enum(["draft", "published"]);
export type CardStatus = z.infer<typeof CardStatus>;

export const AgentCard = z.object({
  id: AgentCardId,
  revision: z.number().int().nonnegative(),
  /** Counts up each time a published card is saved, so an agent can tell which version it was given. */
  version: z.number().int().positive(),
  status: CardStatus,
  manifest: CardManifest,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type AgentCard = z.infer<typeof AgentCard>;

export const SaveCardRequest = z.strictObject({ manifest: CardManifest, publish: z.boolean().default(false) });
export type SaveCardRequest = z.infer<typeof SaveCardRequest>;

export const CardPage = z.object({ data: z.array(AgentCard), nextCursor: z.string().nullable() });
export type CardPage = z.infer<typeof CardPage>;
