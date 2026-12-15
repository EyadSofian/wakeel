import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { signingKeys, signPolarWebhook, verifyPolarSignature } from "../src/billing/signature";

/** Polar webhook signatures (ADR-106 §3): Standard Webhooks, plus Polar's pre-2026-09 scheme. */

// A Standard Webhooks secret: whsec_ + base64 of 32 bytes. Test-only, never a real endpoint's.
const SECRET = `whsec_${Buffer.alloc(32, 7).toString("base64")}`;
const NOW = new Date("2026-12-14T12:00:00.000Z");
const TS = Math.floor(NOW.getTime() / 1000);
const BODY = '{"type":"subscription.active","timestamp":"2026-12-14T12:00:00Z","data":{"id":"s1"}}';

const headers = (over: Record<string, string> = {}) => ({
  "webhook-id": "msg_2abc",
  "webhook-timestamp": String(TS),
  "webhook-signature": signPolarWebhook(BODY, SECRET, "msg_2abc", TS),
  ...over,
});

const verify = (h: Record<string, string | undefined>, body = BODY, secret = SECRET, now = NOW) =>
  verifyPolarSignature(Buffer.from(body, "utf8"), h, secret, now);

describe("verifyPolarSignature", () => {
  test("accepts a body signed with the endpoint's secret", () => {
    expect(verify(headers())).toEqual({ ok: true, value: { webhookId: "msg_2abc", timestamp: TS } });
  });

  test("matches the Standard Webhooks reference: key is the decoded secret", () => {
    const key = Buffer.from(SECRET.slice(6), "base64");
    const sig = createHmac("sha256", key).update(`msg_2abc.${TS}.${BODY}`).digest("base64");
    expect(verify(headers({ "webhook-signature": `v1,${sig}` })).ok).toBe(true);
  });

  test("accepts Polar's original scheme, keyed by the whole secret string", () => {
    const sig = createHmac("sha256", Buffer.from(SECRET, "utf8")).update(`msg_2abc.${TS}.${BODY}`).digest("base64");
    expect(verify(headers({ "webhook-signature": `v1,${sig}` })).ok).toBe(true);
  });

  test("accepts when any one of several signatures matches", () => {
    const good = signPolarWebhook(BODY, SECRET, "msg_2abc", TS);
    expect(verify(headers({ "webhook-signature": `v1,AAAA v2,zzz ${good}` })).ok).toBe(true);
  });

  test.each([
    ["a changed body", { body: BODY.replace("active", "revoked") }],
    ["another secret", { secret: `whsec_${Buffer.alloc(32, 8).toString("base64")}` }],
    ["a changed id", { h: { "webhook-id": "msg_other" } }],
    ["a changed timestamp", { h: { "webhook-timestamp": String(TS + 1) } }],
    [
      "an unknown version",
      { h: { "webhook-signature": signPolarWebhook(BODY, SECRET, "msg_2abc", TS).replace("v1,", "v2,") } },
    ],
    ["garbage", { h: { "webhook-signature": "v1,not base64!" } }],
  ] as const)("refuses %s", (_name, change) => {
    const h = { ...headers(), ...("h" in change ? change.h : {}) };
    const result = verify(h, "body" in change ? change.body : BODY, "secret" in change ? change.secret : SECRET);
    expect(result).toEqual({ ok: false, reason: "no_match" });
  });

  test("refuses a missing header or an empty secret", () => {
    expect(verify({ ...headers(), "webhook-signature": undefined })).toEqual({ ok: false, reason: "missing_headers" });
    expect(verify(headers(), BODY, "")).toEqual({ ok: false, reason: "missing_headers" });
  });

  test("allows five minutes of clock difference either way, and no more", () => {
    const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
    expect(verify(headers(), BODY, SECRET, at(300)).ok).toBe(true);
    expect(verify(headers(), BODY, SECRET, at(-300)).ok).toBe(true);
    expect(verify(headers(), BODY, SECRET, at(301))).toEqual({ ok: false, reason: "too_old" });
    expect(verify(headers(), BODY, SECRET, at(-301))).toEqual({ ok: false, reason: "too_new" });
    expect(verify(headers({ "webhook-timestamp": "12.5" }))).toEqual({ ok: false, reason: "bad_timestamp" });
  });

  test("a secret that is not base64 after whsec_ is used as it is", () => {
    expect(signingKeys("plain-secret")).toEqual([Buffer.from("plain-secret", "utf8")]);
    expect(signingKeys(SECRET)).toHaveLength(2);
  });
});
