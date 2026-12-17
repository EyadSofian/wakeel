import type { DeliveryState } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { advanceDelivery, retryDelaySeconds, revalidateSend, type SendContext } from "../src/index";

describe("advanceDelivery", () => {
  test.each([
    ["queued", "sending", "sending"],
    ["sent", "delivered", "delivered"],
    ["delivered", "sent", "delivered"],
    ["read", "delivered", "read"],
    ["sent", "sent", "sent"],
    ["sending", "unknown", "unknown"],
    ["sent", "unknown", "sent"],
    ["unknown", "delivered", "delivered"],
    ["unknown", "failed", "failed"],
    ["sent", "failed", "failed"],
    ["delivered", "failed", "delivered"],
    ["read", "failed", "read"],
    ["queued", "cancelled", "cancelled"],
    ["sent", "cancelled", "sent"],
    ["failed", "sent", "failed"],
    ["cancelled", "sent", "cancelled"],
  ] as [DeliveryState, DeliveryState, DeliveryState][])("%s then %s → %s", (current, next, expected) => {
    expect(advanceDelivery(current, next)).toBe(expected);
  });
});

describe("retryDelaySeconds", () => {
  test("backs off three times, then gives up", () => {
    expect([1, 2, 3, 4].map(retryDelaySeconds)).toEqual([5, 30, 120, null]);
  });
});

describe("revalidateSend", () => {
  const ctx = (over: Partial<SendContext> = {}): SendContext => ({
    source: "agent",
    channelActive: true,
    handler: "ai",
    aiPaused: false,
    newerInbound: false,
    consent: "unknown",
    window: "open",
    isTemplate: false,
    usesAgentTag: false,
    ...over,
  });

  test("a healthy agent reply goes", () => {
    expect(revalidateSend(ctx())).toBeNull();
  });

  test.each([
    [{ channelActive: false }, "channel_not_active"],
    [{ window: "closed" }, "window_closed"],
    [{ window: "tag" }, "window_closed"],
    [{ aiPaused: true }, "taken_over"],
    [{ handler: "member" }, "taken_over"],
    [{ handler: "unassigned" }, "handler_changed"],
    [{ newerInbound: true }, "stale_reply"],
  ] as [Partial<SendContext>, string][])("an agent reply with %j is cancelled: %s", (over, code) => {
    expect(revalidateSend(ctx(over))).toBe(code);
  });

  test("a template may go through a closed window; the agent tag opens the tag window", () => {
    expect(revalidateSend(ctx({ source: "member", window: "closed", isTemplate: true }))).toBeNull();
    expect(revalidateSend(ctx({ source: "member", window: "tag", usesAgentTag: true }))).toBeNull();
    expect(revalidateSend(ctx({ source: "member", window: "tag" }))).toBe("window_closed");
  });

  test("a member's explicit reply ignores takeover, staleness and opt-out", () => {
    expect(
      revalidateSend(
        ctx({ source: "member", handler: "member", aiPaused: true, newerInbound: true, consent: "opted_out" }),
      ),
    ).toBeNull();
  });

  test("automation stops for an opted-out customer, an agent reply does not", () => {
    expect(revalidateSend(ctx({ source: "automation", consent: "opted_out" }))).toBe("opted_out");
    expect(revalidateSend(ctx({ source: "agent", consent: "opted_out" }))).toBeNull();
  });
});
