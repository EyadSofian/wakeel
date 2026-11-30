/**
 * `insightsAds`: which ads are running (or all ads) with their figures and creatives, in one call.
 *
 * Why it exists. On 2026-11-30 the owner asked "إيه الإعلانات اللي شغالة" and then for their
 * creatives. /api/ads-creatives has 2,658 rows; read 50 at a time that was 53 calls and 59 s, so the
 * agent stopped early, listed two ads and said it could not send the pictures. Insights Hub's
 * insights_get now filters, sorts and trims a list on the server (where, fields, sort), so this tool
 * asks for exactly the running ads, sorted, with one picture link each.
 */
import { newElementId } from "@wakeel/contracts";
import { MCP_CALL_SOURCE, MCP_RESULT_SOURCE } from "./mcp-result";
import type { CodeTool } from "./mcp-tools";
import { sandboxSource } from "./sandbox-source";

export const AD_SORTS = ["spend", "crmLeads", "won", "revenue", "roas"] as const;

/**
 * One ad row for the model: names, status, figures (CPL computed when spend and leads are there),
 * and one picture and one post link. Runs in the sandbox, so it uses nothing from outside its body.
 */
export const shapeAd = (row: unknown): Record<string, unknown> => {
  const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const spend = num(r["spend"]);
  const leads = num(r["crmLeads"]);
  const out: Record<string, unknown> = {
    ad: str(r["ad"]),
    campaign: str(r["campaign"]),
    platform: str(r["platform"]),
    status: str(r["status"]),
    type: str(r["mediaType"]) ?? str(r["creativeType"]),
    headline: str(r["headline"]),
    spend,
    leads,
    won: num(r["won"]),
    revenue: num(r["revenue"]),
    roas: num(r["roas"]),
    cpl: spend !== undefined && leads ? Math.round((spend / leads) * 100) / 100 : undefined,
    image: str(r["thumbnailUrl"]) ?? str(r["imageUrl"]),
    link: str(r["permalinkUrl"]),
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
};

export const AD_FIELDS = [
  "ad",
  "campaign",
  "platform",
  "status",
  "mediaType",
  "creativeType",
  "headline",
  "spend",
  "crmLeads",
  "won",
  "revenue",
  "roas",
  "thumbnailUrl",
  "imageUrl",
  "permalinkUrl",
] as const;

function source(): string {
  return `${sandboxSource("shapeAd", shapeAd)}
${MCP_RESULT_SOURCE}
${MCP_CALL_SOURCE}
const SORTS = ${JSON.stringify(AD_SORTS)};
const sortBy = SORTS.includes(input.sortBy) ? input.sortBy : "spend";
const where = {};
if ((input.status || "running") === "running") where.status = "ACTIVE";
if (input.platform) where.platform = input.platform;
if (input.campaign) where.campaign = { contains: input.campaign };
if (input.deliveredOnly) where.spend = { gt: 0 };
const offset = input.offset || 0;
const limit = Math.min(Math.max(input.limit || 10, 1), 25);
const r = await call("insights_get", {
  endpoint: "/api/ads-creatives",
  params: { from: input.from, to: input.to },
  path: "rows",
  where,
  fields: ${JSON.stringify(AD_FIELDS)},
  sort: { field: sortBy, order: input.order === "asc" ? "asc" : "desc" },
  offset,
  limit,
});
// The campaigns behind the matching ads: one more call on the same cached list, campaign names only.
let campaigns = null;
if ((input.status || "running") === "running") {
  const c = await call("insights_get", { endpoint: "/api/ads-creatives", params: { from: input.from, to: input.to }, path: "rows", where, fields: ["campaign"], offset: 0, limit: 1000 });
  const names = [...new Set((Array.isArray(c.data) ? c.data : []).map((x) => x.campaign).filter(Boolean))];
  campaigns = { running: names.length, names: names.slice(0, 30) };
}
if (typeof r.matched !== "number") throw new Error("Insights Hub did not filter the ads list (its server may be restarting). Say the running ads could not be read right now; do not guess.");
const rows = (Array.isArray(r.data) ? r.data : []).map(shapeAd).map((x, i) => ({ rank: offset + i + 1, ...x }));
return {
  period: { from: input.from, to: input.to },
  showing: (input.status || "running") === "running" ? "running ads (status ACTIVE now)" : "all ads",
  sortedBy: sortBy + ((input.order === "asc") ? ", lowest first" : ", highest first"),
  total: r.matched,
  offset,
  returned: rows.length,
  nextOffset: typeof r.nextOffset === "number" ? r.nextOffset : null,
  ...(campaigns ? { campaigns } : {}),
  ads: rows,
};`;
}

/** The node's ads and creatives tool. Read-only. */
export function insightsAdsTool(): CodeTool {
  return {
    id: newElementId("tool"),
    type: "code",
    name: "insightsAds",
    description:
      "Ads with their creatives in one call: by default the ads running now (status ACTIVE), sorted by spend in the period, 10 a page, each with campaign, platform, type, headline, spend, leads, won, revenue, ROAS, CPL (USD), one picture URL (image) and the post link; total says how many ads match, campaigns how many campaigns they run in (with names); more with offset = nextOffset. " +
      "Use it for running ads or campaigns, the best, worst or winning ads and creatives (filter by campaign for one course, e.g. CFM), and to show creatives: send the image URLs as image messages.",
    input: {
      type: "object",
      properties: {
        from: { type: "string", format: "date", description: "First day of the period for the figures, Cairo time." },
        to: { type: "string", format: "date", description: "Last day, Cairo time." },
        status: {
          type: "string",
          enum: ["running", "all"],
          description: "running (default) = status ACTIVE now; all = every ad.",
        },
        deliveredOnly: { type: "boolean", description: "Only ads that spent in the period." },
        sortBy: {
          type: "string",
          enum: [...AD_SORTS],
          description: "spend (default), crmLeads, won, revenue or roas.",
        },
        order: { type: "string", enum: ["desc", "asc"], description: "desc = highest first (default)." },
        offset: { type: "integer", minimum: 0, description: "0, then nextOffset." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "Ads per page, 10 by default." },
        platform: { type: "string", description: "Optional: meta, tiktok, snapchat or google." },
        campaign: {
          type: "string",
          description:
            "Optional: part of a campaign name; campaigns are named after their course (CFM, PMP, interior).",
        },
      },
      required: ["from", "to"],
    },
    source: source(),
    sideEffects: false,
    timeoutMs: 30_000,
  } satisfies CodeTool;
}
