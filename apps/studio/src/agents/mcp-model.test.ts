import type { McpPinnedTool } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { mcpRows, pinMcpTool, setMcpTimeout, unpinMcpTool } from "./mcp-model";

/** ADR-109 §4: the inspector's list of a server's tools, and what ticking one does to the spec. */

const pin = (name: string, hash = "a".repeat(64), description = `Reads ${name}.`): McpPinnedTool => ({
  name,
  description,
  inputSchema: { type: "object", properties: {} },
  hash,
});

describe("mcpRows", () => {
  test("before the server is loaded, shows what the spec allows", () => {
    const rows = mcpRows({ allow: ["insights_read", "insights_get"], pinned: [pin("insights_read")] });
    expect(rows.map((r) => [r.name, r.state, r.checked])).toEqual([
      ["insights_read", "pinned", true],
      ["insights_get", "unpinned", true],
    ]);
  });

  test("after loading, marks changed, new and removed tools", () => {
    const listed = [pin("insights_read", "b".repeat(64)), pin("insights_list_surfaces"), pin("insights_get")];
    const rows = mcpRows(
      { allow: ["insights_read", "insights_get", "insights_old"], pinned: [pin("insights_read"), pin("insights_old")] },
      listed,
    );
    expect(rows.map((r) => [r.name, r.state, r.checked])).toEqual([
      ["insights_read", "changed", true],
      ["insights_list_surfaces", "available", false],
      ["insights_get", "unpinned", true],
      ["insights_old", "removed", true],
    ]);
  });
});

describe("pinning", () => {
  test("ticking a tool allows it and pins the server's version; ticking again replaces the pin", () => {
    const tool = { allow: ["insights_read"], pinned: [pin("insights_read")] };
    const added = pinMcpTool(tool, pin("insights_get"));
    expect(added.allow).toEqual(["insights_read", "insights_get"]);
    const updated = pinMcpTool(added, pin("insights_read", "c".repeat(64), "تقرأ السطح."));
    expect(updated.allow).toEqual(["insights_read", "insights_get"]);
    expect(updated.pinned.find((p) => p.name === "insights_read")?.hash).toBe("c".repeat(64));
    expect(updated.pinned).toHaveLength(2);
  });

  test("using the server's new version keeps the time limit the builder set", () => {
    const tool = { allow: ["insights_creatives"], pinned: [{ ...pin("insights_creatives"), timeoutMs: 150_000 }] };
    const updated = pinMcpTool(tool, pin("insights_creatives", "d".repeat(64)));
    expect(updated.pinned[0]).toMatchObject({ hash: "d".repeat(64), timeoutMs: 150_000 });
    expect(setMcpTimeout(updated, "insights_creatives", undefined).pinned[0]?.timeoutMs).toBeUndefined();
    expect(setMcpTimeout(updated, "insights_creatives", 60_000).pinned[0]?.timeoutMs).toBe(60_000);
  });

  test("unticking removes the tool from both lists", () => {
    const tool = { allow: ["insights_read", "insights_get"], pinned: [pin("insights_read")] };
    expect(unpinMcpTool(tool, "insights_read")).toEqual({ allow: ["insights_get"], pinned: [] });
  });
});
