/**
 * `insightsSummary`: the headline figures of a period from Insights Hub in one small answer.
 *
 * Why it exists. On 2026-11-30 the owner asked "جبنا كام ايراد وصرفنا كام". The agent read the
 * overview summary (about 21,000 characters, hundreds of fields), the platform passed it the first
 * 12,000, revenue and spend were not among them, and the agent said the data could not be read. This
 * tool reads the same summary inside the sandbox and returns only what a manager asks about: money,
 * leads, deals, calls, and the best and worst campaign, about 1,500 characters.
 */
import { newElementId } from "@wakeel/contracts";
import { MCP_CALL_SOURCE, MCP_RESULT_SOURCE } from "./mcp-result";
import type { CodeTool } from "./mcp-tools";
import { sandboxSource } from "./sandbox-source";

/**
 * Picks the headline figures from an `insights_read` overview summary. Missing figures are left out,
 * never written as zero. Money is in the dashboard's reporting currency, USD. Runs in the sandbox, so
 * it uses nothing from outside its own body.
 */
export const pickSummary = (read: unknown): Record<string, unknown> => {
  const r = (read && typeof read === "object" ? read : {}) as {
    status?: string;
    reason?: string;
    period?: unknown;
    summary?: Record<string, unknown>;
    freshness?: { syncedAt?: unknown };
    coverage?: { complete?: unknown };
    caveats?: unknown[];
  };
  if (r.status && r.status !== "OK" && r.status !== "PARTIAL")
    throw new Error(`Insights Hub: ${r.status}${r.reason ? ` — ${r.reason}` : ""}. Do not guess figures.`);
  const s = r.summary ?? {};
  const num = (k: string): number | undefined => {
    const v = s[k];
    return typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined;
  };
  const text = (k: string): string | undefined => (typeof s[k] === "string" ? (s[k] as string) : undefined);
  const pack = (pairs: [string, unknown][]): Record<string, unknown> => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of pairs) {
      if (v === undefined) continue;
      if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0) continue;
      o[k] = v;
    }
    return o;
  };
  const campaign = (prefix: string, name: string | undefined) => {
    const c = pack([
      ["name", name],
      ["spend", num(`${prefix}.spend`)],
      ["leads", num(`${prefix}.crmLeads`)],
      ["won", num(`${prefix}.won`)],
      ["revenue", num(`${prefix}.revenue`)],
      ["roas", num(`${prefix}.roas`)],
      ["cpl", num(`${prefix}.cpl`)],
    ]);
    return Object.keys(c).length > 1 ? c : undefined;
  };
  return pack([
    ["period", r.period],
    ["complete", r.coverage ? r.coverage.complete !== false : undefined],
    ["syncedAt", r.freshness?.syncedAt],
    [
      "money",
      pack([
        ["currency", "USD"],
        ["spend", num("spend")],
        [
          "spendByPlatform",
          pack([
            ["meta", num("spendMeta")],
            ["tiktok", num("spendTikTok")],
            ["snapchat", num("spendSnap")],
            ["google", num("spendGoogle")],
          ]),
        ],
        ["revenueCollected", num("paidRevenue") ?? num("revenue")],
        ["revenueAttributedToAds", num("attributedRevenue")],
        ["roas", num("roas")],
        ["roasAttributed", num("attributedRoas")],
        ["cpl", num("cpl")],
        ["costPerWonDeal", num("cpaWon")],
        ["avgOrder", num("avgOrder")],
        ["target", num("totalTarget")],
        ["targetAchievementPct", num("totalAchievementPaid")],
      ]),
    ],
    [
      "leads",
      pack([
        ["total", num("totalLeads")],
        ["fromCampaigns", num("leadsFromCampaign")],
        ["other", num("leadsOther")],
        ["inCrm", num("crmLeads")],
        ["onAdPlatforms", num("platformLeads")],
      ]),
    ],
    [
      "deals",
      pack([
        ["closedWonInPeriod", num("periodClosedWon")],
        ["wonFromPeriodLeads", num("won")],
        ["closedLostInPeriod", num("periodClosedLost")],
        ["conversionRatePct", num("conversionRate")],
        ["avgCloseDays", num("avgCloseDays")],
      ]),
    ],
    [
      "calls",
      pack([
        ["total", num("totalCalls")],
        ["answerRatePct", num("answerRate")],
      ]),
    ],
    [
      "ads",
      pack([
        ["impressions", num("impressions")],
        ["ctrPct", num("ctrAll")],
        ["cpm", num("cpm")],
        ["cpc", num("cpc")],
      ]),
    ],
    [
      "campaigns",
      pack([
        ["best", campaign("best", text("best.campaignName") ?? text("best.name") ?? text("campaignName"))],
        ["worst", campaign("worst", text("worst.campaignName") ?? text("worst.name"))],
      ]),
    ],
    ["caveats", Array.isArray(r.caveats) ? r.caveats.slice(0, 3).map((c) => String(c).slice(0, 200)) : undefined],
  ]);
};

function source(): string {
  return `${sandboxSource("pickSummary", pickSummary)}
${MCP_RESULT_SOURCE}
${MCP_CALL_SOURCE}
const filters = { from: input.from, to: input.to };
if (input.course) filters.course = input.course;
if (input.platform) filters.platform = input.platform;
const read = await call("insights_read", { surface: "overview", operation: "summary", filters, lang: "ar" });
return pickSummary(read);`;
}

/** The node's headline-figures tool. Read-only. */
export function insightsSummaryTool(): CodeTool {
  return {
    id: newElementId("tool"),
    type: "code",
    name: "insightsSummary",
    description:
      "Headline figures of the Engosoft marketing & sales dashboard for a period, in one small answer: money (spend in total and per platform, collected revenue, revenue attributed to ads, ROAS, CPL, cost per won deal, target and achievement; USD), leads, deals (closed-won in the period and won from the period's leads), calls, ad delivery, and the best and worst campaign with their figures. " +
      "Use it first for any how-much / how-many / how-are-we-doing question about revenue, spend, leads, deals or performance. For rankings use insightsRank; for one row's details use insightsRead or insightsGet.",
    input: {
      type: "object",
      properties: {
        from: { type: "string", format: "date", description: "First day, Cairo time." },
        to: { type: "string", format: "date", description: "Last day, Cairo time." },
        course: { type: "string", description: "Optional course filter." },
        platform: { type: "string", description: "Optional ad platform filter (meta, snapchat, tiktok, google)." },
      },
      required: ["from", "to"],
    },
    source: source(),
    sideEffects: false,
    timeoutMs: 30_000,
  } satisfies CodeTool;
}
