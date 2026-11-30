/**
 * `insightsRank`: one call that answers "who/what is best or worst by X" from Insights Hub, over
 * every row, ten at a time.
 *
 * Why it exists. On 2026-11-30 the agent was asked to compare the sales team. `insights_read`
 * returned all 67 salespeople (40 KB), the platform passed the model the first 12,000 characters,
 * and the agent ranked the five it could see, named the wrong person best, and spent 11 steps paging
 * an endpoint by hand. This tool reads the whole board inside the sandbox, sorts it there, and hands
 * the model one small, complete page: the rank, the figures it was ranked by, the total, and where
 * the next page starts. The model copies figures; it never sorts or sums.
 */
import { newElementId } from "@wakeel/contracts";
import type { CodeTool } from "./mcp-tools";

/** How a board is read and what it can be ranked by. Metric descriptions are shown to the model. */
export interface Board {
  /** `read`: insights_read rows of one kind. `get`: insights_get rows of an endpoint, paged. */
  source:
    | { tool: "insights_read"; surface: string; view?: string; operation: string; kind: string }
    | { tool: "insights_get"; endpoint: string; path: string; pageSize: number };
  /** Field holding the row's name, then a fallback. */
  name: readonly string[];
  /** Field shown beside the name (team, campaign, platform). */
  group?: string;
  metrics: Record<string, string>;
  /** Figures shown on every row besides the ranked one. */
  show: readonly string[];
  /** A row counts only if this field is a positive number (an ad that delivered in the period). */
  requirePositive?: string;
  /** Rows the source returns at most; reaching it means the board may be cut. */
  cap?: number;
}

export const BOARDS: Record<string, Board> = {
  salespeople: {
    source: { tool: "insights_read", surface: "teams", view: "agents", operation: "list", kind: "salesperson" },
    name: ["displayName", "name"],
    group: "team",
    metrics: {
      paidRevenue: "collected revenue in USD (Odoo payments)",
      achievementPaid: "target achievement %, collected over the monthly target",
      target: "monthly target in USD",
      cleanLeads: "leads owned",
      won: "won deals",
      lost: "lost deals",
      conversionRate: "lead-to-won conversion %",
      decidedConversionRate: "won over decided (won+lost) %",
      invoices: "paid invoices",
      totalCalls: "phone calls",
      outboundCalls: "outbound calls",
      answeredCalls: "answered calls",
      answerRate: "answered calls %",
    },
    show: ["paidRevenue", "target", "achievementPaid", "cleanLeads", "won", "conversionRate", "totalCalls"],
    cap: 60,
  },
  teams: {
    source: { tool: "insights_read", surface: "teams", view: "agents", operation: "list", kind: "team" },
    name: ["name"],
    metrics: {
      revenue: "revenue in USD",
      crmLeads: "CRM leads",
      won: "won deals",
      lost: "lost deals",
      conversionRate: "lead-to-won conversion %",
      orders: "sale orders",
      avgOrder: "average order in USD",
      peopleCount: "people in the team",
    },
    show: ["revenue", "crmLeads", "won", "conversionRate", "orders", "peopleCount"],
    cap: 20,
  },
  courses: {
    source: { tool: "insights_read", surface: "courses", operation: "list", kind: "course" },
    name: ["name"],
    group: "mainCategory",
    metrics: {
      revenue: "revenue in USD",
      spend: "ad spend in USD",
      crmLeads: "CRM leads",
      cpl: "cost per CRM lead in USD (lower is better)",
      won: "won deals",
      roas: "return on ad spend (revenue / spend)",
      conversionRate: "lead-to-won conversion %",
    },
    show: ["revenue", "spend", "crmLeads", "cpl", "won", "roas"],
    cap: 30,
  },
  campaigns: {
    source: { tool: "insights_get", endpoint: "/api/campaigns", path: "rows", pageSize: 300 },
    name: ["name", "campaignName"],
    group: "course",
    metrics: {
      spend: "ad spend in USD",
      revenue: "revenue in USD",
      roas: "return on ad spend",
      cpl: "cost per CRM lead in USD (lower is better)",
      cpa: "cost per won deal in USD (lower is better)",
      crmLeads: "CRM leads",
      platformLeads: "leads reported by the ad platform",
      won: "won deals",
      conversionRate: "lead-to-won conversion %",
      ctrAll: "click-through rate %",
      cpc: "cost per click in USD (lower is better)",
      impressions: "impressions",
      revenuePerLead: "revenue per lead in USD",
    },
    show: ["spend", "crmLeads", "cpl", "won", "revenue", "roas"],
    requirePositive: "spend",
  },
  ads: {
    source: { tool: "insights_get", endpoint: "/api/ads-creatives", path: "rows", pageSize: 400 },
    name: ["ad", "creativeName"],
    group: "campaign",
    metrics: {
      spend: "ad spend in USD",
      revenue: "revenue in USD",
      roas: "return on ad spend",
      crmLeads: "CRM leads",
      platformLeads: "leads reported by the ad platform",
      won: "won deals",
      ctrAll: "click-through rate %",
      cpc: "cost per click in USD (lower is better)",
      impressions: "impressions",
    },
    show: ["spend", "crmLeads", "won", "revenue", "roas", "ctrAll"],
    requirePositive: "spend",
  },
};

export interface RankInput {
  metric: string;
  order: "desc" | "asc";
  offset: number;
  limit: number;
  show: readonly string[];
  name: readonly string[];
  group?: string | undefined;
  requirePositive?: string | undefined;
}

export interface RankPage {
  metric: string;
  order: "desc" | "asc";
  total: number;
  offset: number;
  returned: number;
  /** Where the next page starts; null on the last page. */
  nextOffset: number | null;
  /** Rows without a value for the metric; listed after every ranked row. */
  withoutValue: number;
  rows: { rank: number; name: string; group?: string; value: number | null; figures: Record<string, number> }[];
}

/**
 * Ranks rows by one metric and returns one page. Self-contained on purpose: its source is embedded in
 * the sandbox tool, so it uses nothing from outside its own body. Ties keep the name order, money and
 * rates are rounded to two decimals, and rows without a value come last, never first.
 */
export function rankRows(rows: readonly Record<string, unknown>[], o: RankInput): RankPage {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const round = (v: number) => Math.round(v * 100) / 100;
  const nameOf = (r: Record<string, unknown>) => {
    for (const k of o.name) if (typeof r[k] === "string" && (r[k] as string).trim()) return (r[k] as string).trim();
    return "(unnamed)";
  };
  const kept = o.requirePositive ? rows.filter((r) => (num(r[o.requirePositive as string]) ?? 0) > 0) : rows;
  const items = kept.map((r) => ({ r, name: nameOf(r), value: num(r[o.metric]) }));
  const ranked = items.filter((x) => x.value !== null);
  const blank = items.filter((x) => x.value === null);
  const dir = o.order === "asc" ? 1 : -1;
  ranked.sort((a, b) => dir * ((a.value as number) - (b.value as number)) || a.name.localeCompare(b.name));
  blank.sort((a, b) => a.name.localeCompare(b.name));
  const all = [...ranked, ...blank];
  const offset = Math.max(0, Math.floor(o.offset));
  const limit = Math.min(25, Math.max(1, Math.floor(o.limit)));
  const page = all.slice(offset, offset + limit);
  return {
    metric: o.metric,
    order: o.order,
    total: all.length,
    offset,
    returned: page.length,
    nextOffset: offset + page.length < all.length ? offset + page.length : null,
    withoutValue: blank.length,
    rows: page.map((x, i) => {
      const figures: Record<string, number> = {};
      for (const k of [o.metric, ...o.show]) {
        const v = num(x.r[k]);
        if (v !== null) figures[k] = round(v);
      }
      const group = o.group && typeof x.r[o.group] === "string" ? (x.r[o.group] as string) : undefined;
      return {
        rank: offset + i + 1,
        name: x.name,
        ...(group ? { group } : {}),
        value: x.value === null ? null : round(x.value),
        figures,
      };
    }),
  };
}

/** The boards, their metrics and what they mean, as the model reads them in the tool description. */
function boardsText(): string {
  return Object.entries(BOARDS)
    .map(
      ([id, b]) =>
        `${id}: ${Object.entries(b.metrics)
          .map(([m, d]) => `${m} (${d})`)
          .join("; ")}`,
    )
    .join(". ");
}

/**
 * The sandbox body. Reads the board through the Engosoft MCP (egress, config variables), retrying
 * once when Insights Hub does not answer within egress's 10 s (a cold month range answers in 2 s on
 * the second call), keeps the needed fields only, and ranks with `rankRows`.
 */
function source(): string {
  return `const BOARDS = ${JSON.stringify(BOARDS)};
const rankRows = ${rankRows.toString()};
const board = BOARDS[input.board];
if (!board) throw new Error("Unknown board " + input.board + ". Use one of: " + Object.keys(BOARDS).join(", ") + ".");
if (!board.metrics[input.metric]) throw new Error("Board " + input.board + " has no metric " + input.metric + ". Its metrics: " + Object.keys(board.metrics).join(", ") + ".");
const said = typeof event === "object" && event && typeof event.text === "string" && event.text.trim() ? event.text : "(no user message: called by the bot)";
async function call(name, args) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: ctx.idempotencyKey, method: "tools/call", params: { name, arguments: { ...args, user_message: said } } });
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(env.QODO_MCP_URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: "Bearer " + env.QODO_MCP_TOKEN }, body });
      break;
    } catch (error) {
      if (attempt >= 2) throw new Error("Insights Hub did not answer twice: " + (error && error.message ? error.message : error) + ". Say the data could not be read right now; do not guess figures.");
    }
  }
  if (!res.ok) throw new Error("Insights Hub answered HTTP " + res.status + ". Do not guess figures.");
  const out = await res.json();
  if (out.error) throw new Error("Insights Hub refused the call: " + (out.error.message || "unknown error") + ". Do not guess figures.");
  const text = (out.result && Array.isArray(out.result.content) ? out.result.content : []).filter((c) => c && c.type === "text").map((c) => c.text).join("\\n");
  if (out.result && out.result.isError) throw new Error("Insights Hub reported an error: " + text.slice(0, 1000));
  return JSON.parse(text);
}
const period = { from: input.from, to: input.to };
const wanted = [...new Set([...board.name, board.group, input.metric, ...board.show, board.requirePositive].filter(Boolean))];
const pick = (r) => { const o = {}; for (const k of wanted) if (r[k] !== undefined) o[k] = r[k]; return o; };
const extra = {};
if (input.team) extra.salesTeam = input.team;
if (input.course) extra.course = input.course;
if (input.platform) extra.platform = input.platform;
let rows = [];
let complete = true;
if (board.source.tool === "insights_read") {
  const r = await call("insights_read", { surface: board.source.surface, ...(board.source.view ? { view: board.source.view } : {}), operation: board.source.operation, filters: { ...period, ...extra }, lang: "ar" });
  if (r.status && r.status !== "OK" && r.status !== "PARTIAL") throw new Error("Insights Hub: " + r.status + (r.reason ? " — " + r.reason : ""));
  const ofKind = (r.rows || []).filter((x) => x.kind === board.source.kind);
  rows = ofKind.map((x) => pick({ ...x.metrics, name: x.metrics.name || x.label, displayName: x.metrics.displayName || x.label }));
  if (board.cap && ofKind.length >= board.cap) complete = false;
  if (r.coverage && r.coverage.complete === false) complete = false;
} else {
  for (let offset = 0, pages = 0; pages < 12; pages++) {
    const r = await call("insights_get", { endpoint: board.source.endpoint, params: { ...period, ...extra }, path: board.source.path, offset, limit: board.source.pageSize });
    const data = Array.isArray(r.data) ? r.data : [];
    for (const x of data) rows.push(pick(x));
    if (r.nextOffset === undefined || r.nextOffset === null || data.length === 0) break;
    offset = r.nextOffset;
    if (pages === 11) complete = false;
  }
}
const page = rankRows(rows, { metric: input.metric, order: input.order || "desc", offset: input.offset || 0, limit: input.limit || 10, show: board.show, name: board.name, group: board.group, requirePositive: board.requirePositive });
return { board: input.board, period, rankedBy: input.metric + " — " + board.metrics[input.metric] + ", " + ((input.order || "desc") === "asc" ? "lowest first" : "highest first"), complete, ...page };`;
}

/** The node's ranking tool. Read-only; its own timeout covers a retry and a dozen pages. */
export function insightsRankTool(): CodeTool {
  return {
    id: newElementId("tool"),
    type: "code",
    name: "insightsRank",
    description:
      "Ranks a whole Insights Hub board (salespeople, teams, courses, campaigns, ads) by one metric for a period and returns one page, 10 rows by default, with each row's rank and figures, the total and nextOffset. " +
      "Use it for every best / worst / top / bottom / rank / compare-everyone question: it reads every row, so the answer is complete. " +
      "Show the page and say how many there are; when the person asks for more, call it again with offset = nextOffset, never from the start. The metrics of each board are listed on the metric field.",
    input: {
      type: "object",
      properties: {
        board: { type: "string", enum: Object.keys(BOARDS), description: "What to rank." },
        metric: { type: "string", description: `One metric of the chosen board. ${boardsText()}.` },
        from: { type: "string", format: "date", description: "First day, Cairo time." },
        to: { type: "string", format: "date", description: "Last day, Cairo time." },
        order: {
          type: "string",
          enum: ["desc", "asc"],
          description: "desc = highest first (default); asc = lowest first.",
        },
        offset: { type: "integer", minimum: 0, description: "Where the page starts: 0, then nextOffset." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "Rows per page, 10 by default." },
        team: { type: "string", description: "Optional sales team name, for salespeople." },
        course: { type: "string", description: "Optional course filter." },
        platform: { type: "string", description: "Optional ad platform filter (meta, snapchat, tiktok, google)." },
      },
      required: ["board", "metric", "from", "to"],
    },
    source: source(),
    sideEffects: false,
    timeoutMs: 45_000,
  } satisfies CodeTool;
}
