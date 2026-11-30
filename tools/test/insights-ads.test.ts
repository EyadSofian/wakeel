import { checkJsonSchema } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { insightsAdsTool, shapeAd } from "../pilot/engosoft/insights-ads";

/** Running ads with creatives (2026-11-30: the agent listed 2 of 112 and sent no pictures). Made-up rows. */
describe("shapeAd", () => {
  test("keeps names, figures, one picture and the post link; computes CPL", () => {
    expect(
      shapeAd({
        ad: "PMP-NOV26-AD2",
        campaign: "PMP-4/11/26",
        platform: "meta",
        status: "ACTIVE",
        mediaType: "video",
        headline: "تأهل لاختبار PMP",
        spend: 89.0712,
        crmLeads: 20,
        won: 1,
        revenue: 427.28,
        roas: 4.8,
        thumbnailUrl: "https://scontent.fbcdn.net/t.jpg",
        imageUrl: "https://www.facebook.com/ads/image/?d=x",
        permalinkUrl: "https://www.facebook.com/123",
        body: "not sent",
      }),
    ).toEqual({
      ad: "PMP-NOV26-AD2",
      campaign: "PMP-4/11/26",
      platform: "meta",
      status: "ACTIVE",
      type: "video",
      headline: "تأهل لاختبار PMP",
      spend: 89.07,
      leads: 20,
      won: 1,
      revenue: 427.28,
      roas: 4.8,
      cpl: 4.45,
      image: "https://scontent.fbcdn.net/t.jpg",
      link: "https://www.facebook.com/123",
    });
  });

  test("no leads means no CPL, and missing fields are left out", () => {
    expect(shapeAd({ ad: "x", spend: 10, crmLeads: 0, imageUrl: "https://a.test/i.png" })).toEqual({
      ad: "x",
      spend: 10,
      leads: 0,
      image: "https://a.test/i.png",
    });
  });
});

describe("the insightsAds tool", () => {
  const tool = insightsAdsTool();
  test("its input schema is in the platform's JSON Schema subset", () => {
    expect(checkJsonSchema(tool.input)).toEqual([]);
  });
  test("its description fits the platform's 1,000-character limit", () => {
    expect(tool.description.length).toBeLessThanOrEqual(1_000);
  });
  test("it asks the server for running ads, sorted and trimmed, in one call", () => {
    expect(tool.source).toContain('where.status = "ACTIVE"');
    expect(tool.source).toContain('endpoint: "/api/ads-creatives"');
    expect(tool.sideEffects).toBe(false);
  });
});
