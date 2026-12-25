import { AgentSpec, CardManifest, newId } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { cardItemsAr } from "../../i18n/messages/ar/card-items";
import { cardItemsEn } from "../../i18n/messages/card-items";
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
      const connections = (["odoo", "google_sheets", "zoho_crm", "email", "database"] as const).map((provider) => ({
        id: newId("int"),
        provider,
      }));
      const tool = libraryTool(card.id, base as never, connections as never);
      expect(tool, card.id).toBeDefined();
      const parsed = AgentSpec.safeParse({ ...base, tools: [tool] });
      // The builder fills these in: a sheet, an HTTP address, a database query.
      const left = parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."));
      const blank = ["tools.0.fixed.spreadsheetId", "tools.0.url", "tools.0.fixed.query"];
      expect(
        left.filter((p) => !blank.includes(p)),
        `${card.id}: ${parsed.success ? "" : parsed.error.issues[0]?.message}`,
      ).toEqual([]);
    }
  });

  test("a card that is not ready adds nothing", () => {
    for (const card of LIBRARY.filter((c) => !c.ready)) expect(libraryTool(card.id, base as never)).toBeUndefined();
  });

  test("adding the same card twice gives two differently named tools", () => {
    const first = libraryTool("n8n_workflow", base as never);
    const second = libraryTool("n8n_workflow", { ...base, tools: [first] } as never);
    expect(first?.name).toBe("run_workflow");
    expect(second?.name).toBe("run_workflow_2");
  });

  test("ids are unique; voice and documents are coming, and media has only image generation ready", () => {
    expect(new Set(LIBRARY.map((c) => c.id)).size).toBe(LIBRARY.length);
    for (const cat of ["voice", "media", "documents"] as const) {
      const cards = LIBRARY.filter((c) => c.category === cat);
      expect(cards.length).toBeGreaterThan(0);
      // ADR-120 §2: generate_image runs on the platform keys (46.6); the rest of media waits.
      expect(cards.filter((c) => c.ready).map((c) => c.id)).toEqual(cat === "media" ? ["generate_image"] : []);
    }
  });

  test("every card has its English and Arabic title and line", () => {
    const en: Record<string, string> = cardItemsEn;
    const ar: Record<string, string> = cardItemsAr;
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

const ODOO_ID = newId("int");

describe("connector cards (ADR-120)", () => {
  test("bind the workspace's connection and derive the model's inputs from the pinned fields", () => {
    const tool = libraryTool("odoo_create", base as never, [{ id: ODOO_ID, provider: "odoo" } as never]) as unknown as {
      kind: string;
      connectionId: string;
      approval: string;
      input: { properties: object };
    };
    expect(tool.kind).toBe("connector");
    expect(tool.connectionId).toBe(ODOO_ID);
    expect(tool.approval).toBe("confirm");
    expect(Object.keys(tool.input.properties)).toContain("phone");
    const read = libraryTool("zoho_find", base as never) as unknown as { approval: string; connectionId: string };
    expect(read).toMatchObject({ approval: "never", connectionId: "" });
  });
});

describe("approval on library cards (ADR-128)", () => {
  const base = AgentSpec.parse({
    specVersion: 1,
    name: "Shop",
    instructions: "Answer questions about the shop and its orders.",
    model: { id: "gpt-6.1-terra" },
  });

  test("a card that posts to another system starts with the customer confirming", () => {
    expect(libraryTool("chatwoot_note", base as never)).toMatchObject({ method: "POST", approval: "confirm" });
  });

  test("a card that only computes starts without approval", () => {
    expect(libraryTool("validate_input", base as never)?.approval).toBe("never");
    expect(libraryTool("map_fields", base as never)?.approval).toBe("never");
  });
});
