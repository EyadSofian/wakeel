import { describe, expect, test } from "vitest";
import { canReply, retryKind, windowRemaining } from "./model";

describe("canReply", () => {
  test("only a closed window needs a template", () => {
    for (const windowState of ["none", "open", "tag"] as const)
      expect(canReply({ windowState, status: "open" })).toBe("yes");
    expect(canReply({ windowState: "closed", status: "open" })).toBe("template_only");
  });
});

describe("retryKind", () => {
  test("a failed send is retried, one that may have been delivered needs confirmation, nothing else retries", () => {
    expect(retryKind("failed")).toBe("retry");
    expect(retryKind("unknown")).toBe("confirm");
    for (const s of ["queued", "sending", "sent", "delivered", "read", "cancelled", undefined] as const)
      expect(retryKind(s)).toBeNull();
  });
});

describe("windowRemaining", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  test("hours and minutes to go, nothing once it has closed or when there is no window", () => {
    expect(windowRemaining("2026-12-17T13:12:00Z", now)).toEqual({ hours: 3, minutes: 12 });
    expect(windowRemaining("2026-12-17T09:59:00Z", now)).toBeNull();
    expect(windowRemaining(null, now)).toBeNull();
  });
});
