import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { auditIpHash, auditIpKey } from "../src/admin";

/** ADR-103: how the key for audit address hashes is chosen, and what the hash is. */
describe("the audit address key", () => {
  const authSecret = "test-only-auth-secret-0123456789abcdef";

  test("a configured key is used as given", () => {
    const configured = "k".repeat(40);
    expect(Buffer.from(auditIpKey(configured, authSecret)).toString()).toBe(configured);
  });

  test("without one, a key is derived from the auth secret, stable and distinct from it", () => {
    const a = auditIpKey(undefined, authSecret);
    expect(a).toHaveLength(32);
    expect(Buffer.from(a)).toEqual(Buffer.from(auditIpKey(undefined, authSecret)));
    expect(Buffer.from(a).toString("hex")).not.toContain(Buffer.from(authSecret).toString("hex"));
    expect(Buffer.from(a)).not.toEqual(Buffer.from(auditIpKey(undefined, `${authSecret}x`)));
  });

  test("the hash is HMAC-SHA256 hex, and nothing for a missing address", () => {
    const key = auditIpKey(undefined, authSecret);
    expect(auditIpHash(key, "203.0.113.7")).toBe(createHmac("sha256", key).update("203.0.113.7").digest("hex"));
    expect(auditIpHash(key, "")).toBeUndefined();
    expect(auditIpHash(key, undefined)).toBeUndefined();
  });
});
