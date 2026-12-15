import { z } from "zod";
import { McpPinnedTool, McpServerFields } from "./agent-spec";

/**
 * `POST /v1/workspaces/{ws}/bots/{botId}/agent/mcp/tools` (ADR-109 §4): the Studio's "Load tools".
 * The API connects to the server through egress with the inspector's address and headers (secrets
 * from the bot's draft values), lists its tools and answers them ready to pin. Nothing is stored.
 */
export const McpToolsRequest = z.strictObject(McpServerFields.shape);
export type McpToolsRequest = z.infer<typeof McpToolsRequest>;

export const McpToolsResponse = z.object({
  /** What the server calls itself in `initialize`. */
  server: z.object({ name: z.string().max(200), version: z.string().max(100) }),
  /** At most 200, in the server's order. */
  tools: z.array(McpPinnedTool).max(200),
});
export type McpToolsResponse = z.infer<typeof McpToolsResponse>;
