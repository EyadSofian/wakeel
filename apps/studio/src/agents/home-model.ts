import type { AgentActivity, AuditEntryResponse } from "@wakeel/contracts";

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
      return `rolled back ${target}`;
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
