import { describe, expect, test } from "vitest";
import { ModelSpec } from "../src/agent-spec";

/** ADR-110 §4: an optional fast model for small talk, never a Sol model. */
describe("ModelSpec.fast", () => {
  test("is optional, and takes a registry id", () => {
    expect(ModelSpec.parse({ id: "gpt-6.1-terra" }).fast).toBeUndefined();
    expect(ModelSpec.parse({ id: "gpt-6.1-terra", fast: "gpt-6-luna" }).fast).toBe("gpt-6-luna");
  });

  test("refuses a Sol model and an empty id", () => {
    expect(ModelSpec.safeParse({ id: "gpt-6.1-terra", fast: "gpt-6.1-sol" }).success).toBe(false);
    expect(ModelSpec.safeParse({ id: "gpt-6.1-terra", fast: "GPT-6.1-SOL" }).success).toBe(false);
    expect(ModelSpec.safeParse({ id: "gpt-6.1-terra", fast: "" }).success).toBe(false);
  });
});
