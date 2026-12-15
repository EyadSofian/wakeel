import { describe, expect, test } from "vitest";
import { AgentSpec, agentSecrets, HttpToolSpec } from "../src/agent-spec";
import { SendMessageRequest, UserData } from "../src/event";

/** ADR-107 §2: the end user's credential on the Bridge, and an HTTP header that forwards it. */

const tool = (headers: Record<string, unknown>) => ({
  kind: "http",
  name: "studio_overview",
  description: "Reads the signed-in person's courses from the studio.",
  method: "GET",
  url: "https://studio.example.com/api/assistant/tools/overview",
  headers,
});

describe("UserData.credential", () => {
  test("takes an opaque value with an optional expiry, or null to delete it", () => {
    expect(UserData.parse({ credential: { value: "eyJhbGciOiJIUzI1NiJ9.e30.sig" } }).credential).toEqual({
      value: "eyJhbGciOiJIUzI1NiJ9.e30.sig",
    });
    expect(
      UserData.parse({ credential: { value: "tok_1", expiresAt: "2026-12-15T20:00:00Z" } }).credential?.expiresAt,
    ).toBe("2026-12-15T20:00:00Z");
    expect(UserData.parse({ credential: null }).credential).toBeNull();
    expect(UserData.parse({}).credential).toBeUndefined();
  });

  test("refuses values that cannot travel in a header, and values that are too long", () => {
    expect(UserData.safeParse({ credential: { value: "" } }).success).toBe(false);
    expect(UserData.safeParse({ credential: { value: "a".repeat(4097) } }).success).toBe(false);
    expect(UserData.safeParse({ credential: { value: "abc\r\nX-Evil: 1" } }).success).toBe(false);
    expect(UserData.safeParse({ credential: { value: "two words" } }).success).toBe(false);
    expect(UserData.safeParse({ credential: { value: "رمز" } }).success).toBe(false);
    expect(UserData.safeParse({ credential: { value: "ok", expiresAt: "tomorrow" } }).success).toBe(false);
  });

  test("rides on sendMessage's user", () => {
    const body = SendMessageRequest.parse({
      userId: "studio_42",
      user: { name: "مي", credential: { value: "tok_1" } },
      message: { type: "text", text: "أهلاً" },
    });
    expect(body.user?.credential?.value).toBe("tok_1");
  });
});

describe("a header that forwards the credential", () => {
  test("parses with and without a prefix", () => {
    const t = HttpToolSpec.parse(
      tool({
        Authorization: { secret: "STUDIO_AGENT_SECRET" },
        "X-Assistant-Identity": { endUser: "credential", prefix: "Bearer " },
        "X-Raw": { endUser: "credential" },
      }),
    );
    expect(t.headers["X-Assistant-Identity"]).toEqual({ endUser: "credential", prefix: "Bearer " });
    expect(t.headers["X-Raw"]).toEqual({ endUser: "credential" });
  });

  test("refuses another source and a prefix that could break the header", () => {
    expect(HttpToolSpec.safeParse(tool({ "X-Id": { endUser: "email" } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ "X-Id": { endUser: "credential", prefix: "a\r\nb" } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ "X-Id": { endUser: "credential", prefix: " Bearer" } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ "X-Id": { endUser: "credential", prefix: "x".repeat(21) } })).success).toBe(
      false,
    );
  });

  test("is not a secret the agent declares (ADR-099 §2)", () => {
    const spec = AgentSpec.parse({
      specVersion: 1,
      name: "Rafiq",
      instructions: "Help the person build their course in the studio, one step at a time.",
      model: { id: "gpt-6.1-terra" },
      tools: [
        tool({
          Authorization: { secret: "STUDIO_AGENT_SECRET" },
          "X-Assistant-Identity": { endUser: "credential" },
        }),
      ],
    });
    expect(agentSecrets(spec)).toEqual([{ name: "STUDIO_AGENT_SECRET", tools: ["studio_overview"] }]);
  });
});
