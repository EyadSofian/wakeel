import { z } from "zod";
import { hmacHex, safeEqual } from "./crypto";

/**
 * ADR-123 §3: a host site tells the web chat who a logged-in visitor is by signing a short token on
 * its own server: `base64url(JSON) + "." + hex(HMAC-SHA256(secret, base64url(JSON)))`. The browser
 * only carries it. A token that does not verify is ignored, and the visitor stays anonymous.
 */

/** The longest payload accepted, as base64url text. */
export const SITE_IDENTITY_MAX_BYTES = 8_192;
/** A token may live at most this long, so a leaked one is useful only briefly. */
export const SITE_IDENTITY_MAX_SECONDS = 86_400;

export const SiteIdentity = z.object({
  sub: z.string().trim().min(1).max(200),
  name: z.string().trim().max(200).optional(),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(32).optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  exp: z.number().int(),
});
export type SiteIdentity = z.infer<typeof SiteIdentity>;

export type SiteIdentityCheck =
  | { ok: true; identity: SiteIdentity }
  | { ok: false; code: "identity_invalid" | "identity_expired" };

/** Signs an identity as a host site would. For tests and for the host sites' own reference code. */
export function signSiteIdentity(secret: string, identity: SiteIdentity): string {
  const payload = Buffer.from(JSON.stringify(identity), "utf8").toString("base64url");
  return `${payload}.${hmacHex(secret, payload)}`;
}

/** Checks a site identity token: signature in constant time, size, shape and expiry. */
export function verifySiteIdentity(secret: string, token: string | undefined, nowSeconds: number): SiteIdentityCheck {
  const invalid = { ok: false, code: "identity_invalid" } as const;
  if (!secret || !token) return invalid;
  const parts = token.split(".");
  if (parts.length !== 2) return invalid;
  const [payload, signature] = parts as [string, string];
  if (payload.length === 0 || payload.length > SITE_IDENTITY_MAX_BYTES) return invalid;
  if (!safeEqual(signature, hmacHex(secret, payload))) return invalid;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return invalid;
  }
  const parsed = SiteIdentity.safeParse(json);
  if (!parsed.success) return invalid;
  if (parsed.data.exp <= nowSeconds) return { ok: false, code: "identity_expired" };
  if (parsed.data.exp > nowSeconds + SITE_IDENTITY_MAX_SECONDS) return invalid;
  return { ok: true, identity: parsed.data };
}
