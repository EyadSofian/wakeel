import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { MCP_RESULT_SOURCE, readMcpResult } from "../pilot/engosoft/mcp-result";

const text = (value: unknown) => ({ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) });

describe("readMcpResult", () => {
  test("a plain answer is its first text block, parsed", () => {
    expect(readMcpResult({ content: [text({ rows: [{ name: "حملة رمضان", spend: 120 }] })] })).toEqual({
      rows: [{ name: "حملة رمضان", spend: 120 }],
    });
  });

  test("media the workspace adds come back as one media list, not glued onto the data", () => {
    // Qodo's withMcpMedia (30 Nov) appends a {media} text block, inline images and resource links.
    const out = readMcpResult({
      content: [
        text({ rows: [{ ad: "Revit MEP", spend: 300 }] }),
        text({ media: [{ kind: "image", url: "https://scontent.fbcdn.net/a.jpg", name: "Revit MEP" }] }),
        { type: "image", data: "iVBORw0KGgo".repeat(5000), mimeType: "image/png" },
        {
          type: "resource_link",
          uri: "https://www.facebook.com/ads/1",
          name: "Revit MEP",
          description: "post: permalink",
        },
      ],
    });
    expect(out).toEqual({
      rows: [{ ad: "Revit MEP", spend: 300 }],
      media: [
        { kind: "image", url: "https://scontent.fbcdn.net/a.jpg", name: "Revit MEP" },
        { kind: "post", url: "https://www.facebook.com/ads/1", name: "Revit MEP" },
      ],
    });
    // The inline image's bytes never reach the model.
    expect(JSON.stringify(out)).not.toContain("iVBORw0KGgo");
  });

  test("a link already in the media list is not listed twice", () => {
    const url = "https://scontent.fbcdn.net/a.jpg";
    const out = readMcpResult({
      content: [
        text({ ok: true }),
        text({ media: [{ kind: "image", url, name: "a" }] }),
        { type: "resource_link", uri: url, name: "a", description: "image: imageUrl" },
      ],
    }) as { media: unknown[] };
    expect(out.media).toHaveLength(1);
  });

  test("a list answer keeps its shape, with media beside it", () => {
    expect(
      readMcpResult({ content: [text([1, 2]), text({ media: [{ kind: "video", url: "https://x.test/v.mp4" }] })] }),
    ).toEqual({
      data: [1, 2],
      media: [{ kind: "video", url: "https://x.test/v.mp4" }],
    });
  });

  test("text that is not JSON is returned as text", () => {
    expect(readMcpResult({ content: [text("لا توجد بيانات لهذه الفترة")] })).toBe("لا توجد بيانات لهذه الفترة");
  });

  test("an error result throws with the server's own words", () => {
    expect(() => readMcpResult({ isError: true, content: [text("Unknown surface")] })).toThrow("Unknown surface");
  });

  test("the sandbox source defines the same function and is valid JavaScript", () => {
    expect(MCP_RESULT_SOURCE).toContain("const readMcpResult = ");
    // Syntax only: node --check parses the file and runs nothing.
    const file = join(mkdtempSync(join(tmpdir(), "mcp-result-")), "tool.mjs");
    writeFileSync(file, `${MCP_RESULT_SOURCE}\nexport { readMcpResult };\n`);
    expect(() => execFileSync(process.execPath, ["--check", file])).not.toThrow();
  });
});
