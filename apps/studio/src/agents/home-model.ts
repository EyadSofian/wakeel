import type { AgentActivity, AuditEntryResponse, PublicPlan, QuotaStatus } from "@wakeel/contracts/browser";
import type { ChartDay } from "@wakeel/ui";

/**
 * The numbers on a home card, from the activity endpoint: this week's total, the change from the
 * week before, and the daily series the sparkline draws. Pure, so it is tested without a screen.
 */
export interface WeekStat {
  total: number;
  /** Rounded percent change from the previous seven days; null when there is nothing to compare. */
  change: number | null;
  /** This week's daily values, oldest first. */
  series: number[];
}

export function weekStat(values: readonly number[] | undefined, days = 7): WeekStat {
  const all = values ?? [];
  const series = all.slice(-days);
  const previous = all.slice(-2 * days, -days);
  const total = series.reduce((a, b) => a + b, 0);
  const before = previous.reduce((a, b) => a + b, 0);
  const change = before === 0 ? null : Math.round(((total - before) / before) * 100);
  while (series.length < days) series.unshift(0);
  return { total, change, series };
}

/** The line under a stat: "+12% from last week", "New this week", "No traffic yet". */
export function changeLabel(stat: WeekStat): string {
  if (stat.change === null) return stat.total > 0 ? "New this week" : "No live traffic yet";
  if (stat.change === 0) return "Same as last week";
  return `${stat.change > 0 ? "+" : ""}${stat.change}% from last week`;
}

export function activityFor(activity: AgentActivity | undefined, botId: string) {
  return activity?.data.find((d) => d.botId === botId);
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 hours ago", "yesterday", "3 days ago". */
export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

/** The SVG path of a sparkline in a 100 × 32 box: the line, and the area under it. */
export function sparkPaths(values: readonly number[]): { line: string; area: string } {
  const n = values.length;
  if (n === 0) return { line: "", area: "" };
  const max = Math.max(...values, 1);
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 30 - (v / max) * 26;
  const points = values.map((v, i) => [x(i), y(v)] as const);
  // A gentle curve through the points (midpoint smoothing), never overshooting below zero.
  let line = `M${points[0]?.[0].toFixed(2)},${points[0]?.[1].toFixed(2)}`;
  for (let i = 1; i < points.length; i++) {
    const [px, py] = points[i - 1] as readonly [number, number];
    const [cx, cy] = points[i] as readonly [number, number];
    const mx = ((px + cx) / 2).toFixed(2);
    line += ` C${mx},${py.toFixed(2)} ${mx},${cy.toFixed(2)} ${cx.toFixed(2)},${cy.toFixed(2)}`;
  }
  const area = `${line} L100,32 L0,32 Z`;
  return { line, area };
}

/** What an audit entry says, in words, for the activity list. Unknown actions read generically. */
export function describeActivity(entry: AuditEntryResponse, names: { agent(id: string): string | undefined }): string {
  const target = entry.target?.type === "bot" ? (names.agent(entry.target.id) ?? "an agent") : "";
  const meta = (entry.meta ?? {}) as Record<string, unknown>;
  switch (entry.action) {
    case "bot.created":
      return `created ${target || String(meta["name"] ?? "an agent")}`;
    case "bot.published":
      return `published ${target}${typeof meta["number"] === "number" ? ` (version ${meta["number"]})` : ""}`;
    case "bot.updated":
      return `updated ${target}`;
    case "bot.deleted":
      return `deleted ${String(meta["name"] ?? "an agent")}`;
    case "bot.rolled_back":
      return `rolled back ${target}${typeof meta["number"] === "number" ? ` to version ${meta["number"]}` : ""}`;
    case "bot.restored":
      return `restored ${typeof meta["number"] === "number" ? `version ${meta["number"]}` : "a version"} of ${target} into its draft`;
    case "bot.imported":
      return `imported ${String(meta["name"] ?? target ?? "an agent")}`;
    case "config_var.set":
      return `set ${String(meta["key"] ?? "a secret")} for ${meta["env"] === "production" ? "live" : "test"}${target ? ` on ${target}` : ""}`;
    case "config_var.deleted":
      return `removed ${String(meta["key"] ?? "a secret")} from ${meta["env"] === "production" ? "live" : "test"}${target ? ` on ${target}` : ""}`;
    case "bot.archived":
      return `archived ${String(meta["name"] ?? "an agent")}`;
    case "bot.unarchived":
      return `restored ${String(meta["name"] ?? target)}`;
    case "bot.purged":
      return `deleted ${String(meta["name"] ?? "an agent")} after 30 days in the archive`;
    case "member.joined":
      return "joined the workspace";
    case "member.role_changed":
      return "changed a member's role";
    case "member.removed":
      return "removed a member";
    case "invitation.created":
      return "invited someone to the workspace";
    case "api_key.created":
      return "created an API key";
    case "api_key.revoked":
      return "revoked an API key";
    case "secret.written":
      return "saved a model key";
    case "connection.created":
      return `connected ${target || "a channel"}`;
    case "file.uploaded":
      return "uploaded a file";
    default:
      return entry.action.replace(/[._]/g, " ");
  }
}

/**
 * ADR-090: when an archived agent is deleted for good, as people read it: "in 29 days", "today".
 * Whole days, rounded down, so the line never promises more time than is left.
 */
export function purgeLabel(purgeAtIso: string, now = Date.now()): string {
  const days = Math.floor((Date.parse(purgeAtIso) - now) / 86_400_000);
  if (days <= 0) return "Deleted within a day";
  return `Deleted in ${days} ${days === 1 ? "day" : "days"}`;
}

/** Whether the typed confirmation matches the agent's name; spaces at the ends do not count. */
export function confirmsName(typed: string, name: string): boolean {
  return typed.trim() !== "" && typed.trim() === name.trim();
}

/**
 * ADR-092 home: the workspace's daily messages and errors, every agent added up, for the last `days`
 * days of the activity endpoint. Days come as `YYYY-MM-DD` in UTC; they are read at noon UTC so no
 * time zone moves a day across midnight.
 */
export function workspaceDays(activity: AgentActivity | undefined, days = 7, locale = "en"): ChartDay[] {
  if (!activity) return [];
  const short = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const from = Math.max(0, activity.days.length - days);
  return activity.days.slice(from).map((day, j) => {
    const i = from + j;
    const date = new Date(`${day}T12:00:00Z`);
    return {
      label: short.format(date),
      title: long.format(date),
      value: activity.data.reduce((sum, d) => sum + (d.messages[i] ?? 0), 0),
      status: activity.data.reduce((sum, d) => sum + (d.errors[i] ?? 0), 0),
    };
  });
}

/** Every agent's daily values added up, for `weekStat` over the whole workspace. */
export function workspaceTotals(activity: AgentActivity | undefined, key: "messages" | "errors"): number[] {
  if (!activity) return [];
  return activity.days.map((_, i) => activity.data.reduce((sum, d) => sum + (d[key][i] ?? 0), 0));
}

const CAPABILITY_LABEL = {
  agency: "Client workspaces",
  templates: "Templates",
  evaluations: "Evaluations",
  whiteLabel: "White label",
} as const;
const TIER_LABEL = { standard: "Standard models", advanced: "Advanced models", premium: "Premium models" } as const;

/**
 * The plan card (ADR-092 FeatureCard): the plan's name, its main limits in one line, and what it
 * includes as chips (ADR-098 §3).
 *
 * The limits are the workspace's own, from the quota endpoint, which resolves the exact plan version
 * the workspace is on. The name and the included capabilities come from the plans on sale
 * (`GET /v1/plans`); a plan not on sale (hidden or retired) shows its key as a name and no chips,
 * rather than borrowing another version's. A workspace on no catalogued plan (a pilot) gets its plan
 * id and the fact that nothing is enforced; nothing is invented for it.
 */
export function planSummary(
  quota: QuotaStatus | undefined,
  plans: readonly PublicPlan[] | undefined,
): { title: string; detail: string; chips: string[] } | null {
  if (!quota) return null;
  const plan = plans?.find((p) => p.key === quota.planKey);
  const name = plan?.name ?? `${quota.planKey.charAt(0).toUpperCase()}${quota.planKey.slice(1)}`;
  const limits = quota.limits;
  if (!quota.enforced || limits === null) {
    return { title: `${name} plan`, detail: "A custom plan: no limits are enforced.", chips: [] };
  }
  const n = new Intl.NumberFormat("en");
  const agents = limits.agents === null ? "Unlimited agents" : `${n.format(limits.agents)} agents`;
  const chips: string[] = plan ? [TIER_LABEL[plan.capabilities.modelTier]] : [];
  for (const [key, label] of Object.entries(CAPABILITY_LABEL) as [keyof typeof CAPABILITY_LABEL, string][]) {
    if (plan?.capabilities[key]) chips.push(label);
  }
  return { title: `${name} plan`, detail: `${agents} · ${n.format(limits.turnsPerMonth)} AI turns a month`, chips };
}

/** "Nour", from "Nour Hassan"; empty when the session has no name. */
export function firstName(name: string | undefined): string {
  return name?.trim().split(/\s+/)[0] ?? "";
}

/**
 * Which subscription notice the Studio home shows (ADR-098 §4), or null for none. Suspended and
 * lapsed are errors because the agents have stopped; grace is a warning because they have not yet.
 */
export function standingNotice(
  standing: QuotaStatus["standing"] | undefined,
): { kind: "suspended" | "lapsed" | "grace"; tone: "error" | "warning" } | null {
  switch (standing?.phase) {
    case "suspended":
      return { kind: "suspended", tone: "error" };
    case "lapsed":
      return { kind: "lapsed", tone: "error" };
    case "grace":
      return { kind: "grace", tone: "warning" };
    default:
      return null;
  }
}
