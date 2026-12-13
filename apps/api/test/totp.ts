import { createHmac } from "node:crypto";

/**
 * TOTP the way an authenticator app does it (RFC 6238 over RFC 4648 base32), so suites exercise
 * better-auth's real two-factor path rather than a stub.
 */

/** RFC 4648 base32, which is how a TOTP secret travels in an otpauth URI. */
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of input.replace(/=+$/, "").toUpperCase()) {
    const index = alphabet.indexOf(ch);
    if (index < 0) continue;
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238. `step` shifts the window, which is how the stale-code case is exercised. */
export function totp(secret: string, step = 0, digits = 6, period = 30): string {
  const counter = Math.floor(Date.now() / 1000 / period) + step;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const code =
    (((hmac[offset] as number) & 0x7f) << 24) |
    (((hmac[offset + 1] as number) & 0xff) << 16) |
    (((hmac[offset + 2] as number) & 0xff) << 8) |
    ((hmac[offset + 3] as number) & 0xff);
  return String(code % 10 ** digits).padStart(digits, "0");
}

export const secretFrom = (uri: string): string => {
  const value = new URL(uri).searchParams.get("secret");
  if (value === null) throw new Error(`no secret in ${uri}`);
  return value;
};

/** A browser keeps whatever cookie the last answer set; these tests do the same. */
export const rotated = (raw: unknown, fallback: string): string => {
  const all = Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : [];
  const session = all.find((v) => v.includes("session_token"));
  return session?.split(";")[0] ?? fallback;
};
