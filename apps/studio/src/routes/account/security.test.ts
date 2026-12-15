import { encode } from "uqr";
import { describe, expect, test } from "vitest";
import { manualKey, qrPath } from "./SecurityScreen";

describe("account security", () => {
  test("manualKey reads the secret and groups it in fours for typing", () => {
    const uri = "otpauth://totp/Wakeelk:eyad%40example.test?secret=JBSWY3DPEHPK3PXPJBSW&issuer=Wakeelk";
    expect(manualKey(uri)).toBe("JBSW Y3DP EHPK 3PXP JBSW");
  });

  test("the QR encodes the whole otpauth URI as a square grid", () => {
    const qr = encode("otpauth://totp/Wakeelk:x?secret=JBSWY3DPEHPK3PXP&issuer=Wakeelk", { border: 2 });
    expect(qr.data).toHaveLength(qr.size);
    expect(qr.data.every((row) => row.length === qr.size)).toBe(true);
    const dark = qr.data.flat().filter(Boolean).length;
    const { size, d } = qrPath("otpauth://totp/Wakeelk:x?secret=JBSWY3DPEHPK3PXP&issuer=Wakeelk");
    expect(size).toBe(qr.size);
    expect(d.match(/M/g)).toHaveLength(dark);
  });
});
