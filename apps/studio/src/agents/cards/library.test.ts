import { AgentSpec, CardManifest } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { catalogue } from "../../i18n/catalogues-test-helper";
import { LIBRARY, libraryTool, manifestTool, suggestions } from "./library";

const base = {
  specVersion: 1,
  name: "Sales assistant",
  instructions: "Answer questions about engineering courses from the knowledge base and the price table.",
  model: { id: "gpt-6.1-terra" },
};

describe("the card library", () => {
  test("every ready card builds a tool the agent spec accepts", () => {
    for (const card of LIBRARY.filter((c) => c.ready)) {
      const tool = libraryTool(card.id, base as never);
      expect(tool, card.id).toBeDefined();
      const parsed = AgentSpec.safeParse({ ...base, tools: [tool] });
      expect(parsed.success, `${card.id}: ${parsed.success ? "" : parsed.error.issues[0]?.message}`).toBe(true);
    }
  });

  test("a card that is not ready adds nothing", () => {
    for (const card of LIBRARY.filter((c) => !c.ready)) expect(libraryTool(card.id, base as never)).toBeUndefined();
  });

  test("adding the same card twice gives two differently named tools", () => {
    const first = libraryTool("odoo_lookup", base as never);
    const second = libraryTool("odoo_lookup", { ...base, tools: [first] } as never);
    expect(first?.name).toBe("odoo_lookup");
    expect(second?.name).toBe("odoo_lookup_2");
  });

  test("ids are unique, and the voice, media and documents categories are listed as coming", () => {
    expect(new Set(LIBRARY.map((c) => c.id)).size).toBe(LIBRARY.length);
    for (const cat of ["voice", "media", "documents"] as const) {
      const cards = LIBRARY.filter((c) => c.category === cat);
      expect(cards.length).toBeGreaterThan(0);
      expect(cards.every((c) => !c.ready)).toBe(true);
    }
  });

  test("every card has its English and Arabic title and line", () => {
    const { en, ar } = catalogue();
    for (const card of LIBRARY) {
      for (const k of [`cards.item.${card.id}.title`, `cards.item.${card.id}.detail`]) {
        expect(en[k], k).toBeTruthy();
        expect(ar[k], k).toBeTruthy();
      }
    }
  });
});

describe("a workspace card as a tool", () => {
  const manifest = CardManifest.parse({
    manifestVersion: 1,
    name: "voice_note",
    title: "Voice note",
    description: "Turns a voice note into text through the company's own service.",
    category: "voice",
    permissions: ["network"],
    tool: {
      kind: "http",
      name: "voice_note",
      description: "Turns a voice note into text through the company's own service.",
      method: "POST",
      url: "https://stt.example.com/transcribe",
    },
  });

  test("takes a free name in the agent", () => {
    const tool = manifestTool(manifest, {
      ...base,
      tools: [{ kind: "handoff", name: "voice_note", description: "Passes the chat to a person." }],
    } as never);
    expect(tool.name).toBe("voice_note_2");
    expect(tool.kind).toBe("http");
  });
});

describe("suggestions", () => {
  test("no channel first; then the sales record; then a connected app", () => {
    expect(suggestions({ channels: 0, hasCrm: false, hasHandoff: false, hasHttpOrMcp: false })).toEqual([
      "channels",
      "erp",
    ]);
    expect(suggestions({ channels: 2, hasCrm: false, hasHandoff: false, hasHttpOrMcp: false })).toEqual(["crm", "erp"]);
    expect(suggestions({ channels: 2, hasCrm: true, hasHandoff: true, hasHttpOrMcp: false })).toEqual(["erp"]);
    expect(suggestions({ channels: 2, hasCrm: true, hasHandoff: true, hasHttpOrMcp: true })).toEqual([]);
  });
});
