import { describe, expect, test } from "vitest";
import { safeRedirect } from "./redirect";

describe("safeRedirect", () => {
  test.each(["/", "/w/wsp_123", "/w/wsp_123/b/bot_9/knowledge", "/invite/tok_1?x=1", "/a#b"])(
    "keeps the same-origin path %s",
    (path) => {
      expect(safeRedirect(path)).toBe(path);
    },
  );

  test.each([
    ["undefined", undefined],
    ["empty", ""],
  ])("falls back to home when the parameter is %s", (_label, value) => {
    expect(safeRedirect(value)).toBe("/");
  });

  describe("rejects off-site destinations", () => {
    test.each([
      ["protocol-relative", "//evil.test/phish"],
      ["backslash authority", "/\\evil.test/phish"],
      ["double backslash", "\\\\evil.test"],
      ["absolute https", "https://evil.test"],
      ["absolute http", "http://evil.test"],
      ["scheme-only", "javascript:alert(1)"],
      ["data url", "data:text/html,<script>alert(1)</script>"],
      ["relative path", "w/wsp_123"],
      ["parent relative", "../admin"],
      ["bare host", "evil.test"],
    ])("%s", (_label, value) => {
      expect(safeRedirect(value)).toBe("/");
    });
  });

  describe("rejects characters the browser may strip after the check", () => {
    test.each([
      ["tab inside an authority", "/\t/evil.test"],
      ["newline", "/\nevil"],
      ["carriage return", "/\revil"],
      ["null byte", "/\u0000evil"],
      ["leading space", " /w/wsp_1"],
      ["delete", "/\u007fevil"],
    ])("%s", (_label, value) => {
      expect(safeRedirect(value)).toBe("/");
    });
  });
});
