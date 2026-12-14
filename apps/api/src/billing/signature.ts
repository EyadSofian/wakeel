import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies a Polar webhook (ADR-106 §3), which follows Standard Webhooks: the signed content is
 * `${webhook-id}.${webhook-timestamp}.${rawBody}`, HMAC-SHA256, sent as one or more space-separated
 * `v1,<base64>` entries in `webhook-signature`.
 *
 * Two keys are tried, because Polar changed schemes on 2026-09-08: the base64-decoded part after
 * `whsec_` (Standard Webhooks, every secret created since), and the UTF-8 bytes of the whole secret
 * (Polar's original scheme). Polar's own SDK tries the same two. The tolerance is Polar's: five
 * minutes either side of our clock. Replay inside that window is stopped by the delivery id, which
 * the caller stores.
 *
 * Written against the Standard Webhooks specification rather than taken from Polar's SDK, which needs
 * Node 24 from 1.1 on.
 */

export const WEBHOOK_TOLERANCE_SECONDS = 300;

export type SignatureFailure = "missing_headers" | "bad_timestamp" | "too_old" | "too_new" | "no_match";

export interface VerifiedHeaders {
  webhookId: string;
  timestamp: number;
}

/** Returns the delivery id and timestamp when the body is signed with `secret`, else why not. */
export function verifyPolarSignature(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
  now: Date,
): { ok: true; value: VerifiedHeaders } | { ok: false; reason: SignatureFailure } {
  const id = single(headers["webhook-id"]);
  const ts = single(headers["webhook-timestamp"]);
  const signature = single(headers["webhook-signature"]);
  if (id === undefined || ts === undefined || signature === undefined || secret === "") {
    return { ok: false, reason: "missing_headers" };
  }
  if (!/^\d{1,12}$/.test(ts)) return { ok: false, reason: "bad_timestamp" };
  const timestamp = Number(ts);
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (timestamp < nowSeconds - WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: "too_old" };
  if (timestamp > nowSeconds + WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: "too_new" };

  const signed = Buffer.concat([Buffer.from(`${id}.${ts}.`, "utf8"), rawBody]);
  const expected = signingKeys(secret).map((key) => createHmac("sha256", key).update(signed).digest());
  for (const entry of signature.split(" ")) {
    const comma = entry.indexOf(",");
    if (comma < 0 || entry.slice(0, comma) !== "v1") continue;
    const given = decodeBase64(entry.slice(comma + 1));
    if (given === undefined) continue;
    for (const digest of expected) {
      if (given.length === digest.length && timingSafeEqual(given, digest)) {
        return { ok: true, value: { webhookId: id, timestamp } };
      }
    }
  }
  return { ok: false, reason: "no_match" };
}

/** The keys a secret may sign with: Standard Webhooks' decoded key first, then the raw string. */
export function signingKeys(secret: string): Buffer[] {
  const raw = Buffer.from(secret, "utf8");
  const decoded = decodeBase64(secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret);
  return decoded !== undefined && decoded.length > 0 && !decoded.equals(raw) ? [decoded, raw] : [raw];
}

/** Signs like Polar does with a Standard Webhooks secret. For tests and the local runbook only. */
export function signPolarWebhook(rawBody: string, secret: string, webhookId: string, timestamp: number): string {
  const [key] = signingKeys(secret);
  const digest = createHmac("sha256", key as Buffer)
    .update(`${webhookId}.${timestamp}.${rawBody}`)
    .digest("base64");
  return `v1,${digest}`;
}

const single = (v: string | string[] | undefined): string | undefined =>
  typeof v === "string" && v.length > 0 && v.length <= 2_000 ? v : undefined;

function decodeBase64(value: string): Buffer | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return undefined;
  return Buffer.from(value, "base64");
}
