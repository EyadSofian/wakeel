import { checkJsonSchema } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { insightsSummaryTool, pickSummary } from "../pilot/engosoft/insights-summary";

/**
 * The headline-figures tool. On 2026-11-30 "how much revenue and spend yesterday" failed: the
 * overview summary is ~21,000 characters, the model saw the first 12,000, missed revenue and spend,
 * and told the owner the data could not be read. Figures here are made up.
 */
const overview = {
  status: "OK",
  period: { from: "2026-11-01", to: "2026-11-29" },
  freshness: { syncedAt: "2026-11-30T02:56:10.523Z", crmAuthority: "odoo-direct" },
  coverage: { complete: true },
  caveats: ["الإيراد هنا بالتحصيل الفعلي من Odoo بتاريخ الدفع، مش الفواتير المفتوحة.", "x".repeat(500)],
  summary: {
    spend: 21449.5037,
    spendMeta: 17654.37,
    spendTikTok: 2625.07,
    spendSnap: 94.54,
    spendGoogle: 1075.5237,
    paidRevenue: 103527.952,
    revenue: 103527.952,
    attributedRevenue: 31681.157,
    roas: 4.8265,
    attributedRoas: 1.477,
    cpl: 8.5184,
    cpaWon: 160.07,
    avgOrder: 348.57,
    totalTarget: 133700,
    totalAchievementPaid: 77.433,
    totalLeads: 3056,
    crmLeads: 1810,
    platformLeads: 2518,
    leadsFromCampaign: 2909,
    leadsOther: 147,
    periodClosedWon: 197,
    won: 134,
    periodClosedLost: 4125,
    conversionRate: 4.3848,
    avgCloseDays: 3.888,
    totalCalls: 28833,
    answerRate: 63.43,
    impressions: 6219336,
    ctrAll: 1.0017,
    cpm: 3.4488,
    cpc: 0.3443,
    campaignName: "cfm-23/11/26-sayed-fomo",
    "best.spend": 282.18,
    "best.crmLeads": 28,
    "best.won": 5,
    "best.revenue": 2882.64,
    "best.roas": 10.2156,
    "best.cpl": 10.0779,
    "worst.campaignName": "CFM Search 17/11/26",
    "worst.spend": 265.57,
    "worst.crmLeads": 30,
    "worst.won": 0,
    "worst.revenue": 0,
    "worst.roas": 0,
    "worst.cpl": 9.48,
    "teamAggregates.spend": 1,
    "ownershipAudit.totalRecords": 3056,
  },
};

describe("pickSummary", () => {
  const out = pickSummary(overview) as Record<string, Record<string, unknown>>;

  test("keeps the headline money, leads, deals and calls, rounded to two places", () => {
    expect(out["money"]).toMatchObject({
      currency: "USD",
      spend: 21449.5,
      spendByPlatform: { meta: 17654.37, tiktok: 2625.07, snapchat: 94.54, google: 1075.52 },
      revenueCollected: 103527.95,
      roas: 4.83,
      cpl: 8.52,
      target: 133700,
      targetAchievementPct: 77.43,
    });
    expect(out["leads"]).toMatchObject({ total: 3056, fromCampaigns: 2909 });
    expect(out["calls"]).toMatchObject({ total: 28833, answerRatePct: 63.43 });
  });

  test("names both meanings of won deals, so 'deals closed yesterday' is not confused with that day's leads", () => {
    expect(out["deals"]).toMatchObject({ closedWonInPeriod: 197, wonFromPeriodLeads: 134, closedLostInPeriod: 4125 });
  });

  test("keeps the best and worst campaign with the figures that explain them", () => {
    expect(out["campaigns"]).toEqual({
      best: {
        name: "cfm-23/11/26-sayed-fomo",
        spend: 282.18,
        leads: 28,
        won: 5,
        revenue: 2882.64,
        roas: 10.22,
        cpl: 10.08,
      },
      worst: { name: "CFM Search 17/11/26", spend: 265.57, leads: 30, won: 0, revenue: 0, roas: 0, cpl: 9.48 },
    });
  });

  test("is small: a fraction of the platform's 12,000-character result budget, with short caveats", () => {
    expect(JSON.stringify(out).length).toBeLessThan(3_000);
    for (const c of out["caveats"] as unknown as string[]) expect(c.length).toBeLessThanOrEqual(200);
    expect(out).toMatchObject({ period: overview.period, complete: true, syncedAt: overview.freshness.syncedAt });
  });

  test("a missing figure is left out, never written as zero", () => {
    const thin = pickSummary({ status: "OK", period: overview.period, summary: { spend: 10 } }) as Record<
      string,
      Record<string, unknown>
    >;
    expect(thin["money"]).toEqual({ currency: "USD", spend: 10 });
    expect(thin["deals"]).toBeUndefined();
  });

  test("a source failure is thrown with its reason, not returned as empty figures", () => {
    expect(() => pickSummary({ status: "UPSTREAM_ERROR", reason: "Odoo did not answer" })).toThrow(
      "Odoo did not answer",
    );
  });
});

describe("the insightsSummary tool", () => {
  const tool = insightsSummaryTool();
  test("its input schema is in the platform's JSON Schema subset", () => {
    expect(checkJsonSchema(tool.input)).toEqual([]);
  });
  test("its description fits the platform's 1,000-character limit", () => {
    expect(tool.description.length).toBeLessThanOrEqual(1_000);
  });
  test("it is read-only", () => {
    expect(tool.sideEffects).toBe(false);
  });
});
