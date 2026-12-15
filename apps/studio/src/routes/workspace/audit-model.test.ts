import { describe, expect, test } from "vitest";
import { AUDIT_FILTERS, auditParams } from "./audit-model";

describe("auditParams", () => {
  test("All sends no action filter", () => {
    expect(auditParams("all", undefined, undefined)).toBe("limit=50");
  });

  test("a kind sends its prefixes, a person its id, and a page its cursor", () => {
    const params = new URLSearchParams(auditParams("people", "usr_01m7a256m0a13warwhczsjhx9a", "c1"));
    expect(params.get("action")).toBe("member.,invitation.");
    expect(params.get("actor")).toBe("usr_01m7a256m0a13warwhczsjhx9a");
    expect(params.get("cursor")).toBe("c1");
  });

  test("every prefix fits the API's filter pattern, at most six per kind", () => {
    for (const f of AUDIT_FILTERS) {
      expect(f.prefixes.length).toBeLessThanOrEqual(6);
      for (const p of f.prefixes) expect(p).toMatch(/^[a-z_]+\.$/);
    }
  });
});
