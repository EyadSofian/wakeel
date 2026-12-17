import { createHmac, timingSafeEqual } from "node:crypto";

/** HMAC-SHA256 of `body` as lower-case hex. */
export const hmacHex = (secret: string, body: string): string =>
  createHmac("sha256", secret).update(body, "utf8").digest("hex");

/** Constant-time equality of two strings of any length. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** `sha256=<hex>` as Meta and many providers send it. */
export function verifySha256Header(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false;
  return safeEqual(header.slice("sha256=".length), hmacHex(secret, rawBody));
}
