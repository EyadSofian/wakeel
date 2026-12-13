import { newId } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { exportFileName, readAgentFile } from "./settings-model";

const spec = {
  specVersion: 1,
  name: "مساعد المبيعات",
  instructions: "أنت مساعد مبيعات لشركة تدريب هندسي. أجب من قاعدة المعرفة فقط.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [{ kbId: newId("kb"), name: "courses", description: "Course outlines and FAQs." }],
};
const file = { format: "wakeel.agent", formatVersion: 1, exportedAt: "2026-12-13T10:00:00.000Z", spec };

describe("readAgentFile", () => {
  test("reads an agent export and names what the import leaves out", () => {
    const read = readAgentFile(JSON.stringify(file));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.dropped).toEqual([{ kind: "knowledge", name: "courses" }]);
  });

  test("refuses text that is not JSON, a workflow bot export, or a newer format", () => {
    expect(readAgentFile("not json")).toEqual({ ok: false });
    expect(readAgentFile(JSON.stringify({ ...file, format: "wakeel.bot" }))).toEqual({ ok: false });
    expect(readAgentFile(JSON.stringify({ ...file, formatVersion: 2 }))).toEqual({ ok: false });
  });
});

describe("exportFileName", () => {
  test("uses the slug, or a plain name when there is none", () => {
    expect(exportFileName("sales-assistant")).toBe("sales-assistant.wakeel.json");
    expect(exportFileName("")).toBe("agent.wakeel.json");
  });
});
