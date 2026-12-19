import { describe, expect, test } from "vitest";
import { hmacHex } from "../src/crypto";
import { SITE_IDENTITY_MAX_BYTES, signSiteIdentity, verifySiteIdentity } from "../src/site-identity";

/** ADR-123 §3: a host site signs who the visitor is; nothing unsigned is trusted. */

const SECRET = "site-identity-secret-canary-0123456789";
const NOW = 1_797_600_000;
const trainee = {
  sub: "odoo:4521",
  name: "م. أحمد سامي",
  email: "ahmed@example.test",
  attributes: { isEnrolled: true, courses: [{ name: "HVAC System Design", progress: 40, nextLesson: "Duct sizing" }] },
};

describe("site identity", () => {
  test("a token the site signed is read back with its name, e-mail and attributes", () => {
    const token = signSiteIdentity(SECRET, { ...trainee, exp: NOW + 3600 });
    expect(verifySiteIdentity(SECRET, token, NOW)).toEqual({ ok: true, identity: { ...trainee, exp: NOW + 3600 } });
  });

  test.each([
    [
      "tampered payload",
      (t: string) =>
        `${Buffer.from(JSON.stringify({ ...trainee, sub: "odoo:1", exp: NOW + 60 })).toString("base64url")}.${t.split(".")[1]}`,
    ],
    ["tampered signature", (t: string) => `${t.split(".")[0]}.${"0".repeat(64)}`],
    ["no signature", (t: string) => t.split(".")[0] as string],
    ["empty", () => ""],
    ["garbage", () => "not.a.token"],
  ])("refuses a %s", (_name, mangle) => {
    const token = signSiteIdentity(SECRET, { ...trainee, exp: NOW + 3600 });
    expect(verifySiteIdentity(SECRET, mangle(token), NOW)).toEqual({ ok: false, code: "identity_invalid" });
  });

  test("refuses another channel's secret", () => {
    const token = signSiteIdentity("another-secret-0123456789abcdef", { ...trainee, exp: NOW + 3600 });
    expect(verifySiteIdentity(SECRET, token, NOW)).toEqual({ ok: false, code: "identity_invalid" });
  });

  test("refuses an expired token and one that lives longer than a day", () => {
    expect(verifySiteIdentity(SECRET, signSiteIdentity(SECRET, { ...trainee, exp: NOW - 1 }), NOW)).toEqual({
      ok: false,
      code: "identity_expired",
    });
    expect(verifySiteIdentity(SECRET, signSiteIdentity(SECRET, { ...trainee, exp: NOW + 86_401 }), NOW)).toEqual({
      ok: false,
      code: "identity_invalid",
    });
  });

  test("refuses a payload over the size limit or without a subject", () => {
    const big = { ...trainee, attributes: { notes: "x".repeat(SITE_IDENTITY_MAX_BYTES) }, exp: NOW + 60 };
    expect(verifySiteIdentity(SECRET, signSiteIdentity(SECRET, big), NOW)).toEqual({
      ok: false,
      code: "identity_invalid",
    });
    const payload = Buffer.from(JSON.stringify({ name: "x", exp: NOW + 60 })).toString("base64url");
    expect(verifySiteIdentity(SECRET, `${payload}.${hmacHex(SECRET, payload)}`, NOW)).toEqual({
      ok: false,
      code: "identity_invalid",
    });
  });

  test("an empty secret never verifies anything", () => {
    const payload = Buffer.from(JSON.stringify({ sub: "x", exp: NOW + 60 })).toString("base64url");
    expect(verifySiteIdentity("", `${payload}.${hmacHex("", payload)}`, NOW)).toEqual({
      ok: false,
      code: "identity_invalid",
    });
  });
});
