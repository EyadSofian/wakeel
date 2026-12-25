import type { AgentActivity, AuditEntryResponse, PublicPlan, QuotaStatus } from "@wakeel/contracts/browser";
import type { ChartDay } from "@wakeel/ui";
import type { LocaleContextValue, MessageKey } from "../i18n";

type Translate = LocaleContextValue["t"];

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
export function changeLabel(stat: WeekStat, t: Translate, locale: string): string {
  if (stat.change === null) return t(stat.total > 0 ? "agentsHome.change.new" : "agentsHome.change.none");
  if (stat.change === 0) return t("agentsHome.change.same");
  const percent = new Intl.NumberFormat(locale, { style: "percent", signDisplay: "exceptZero" }).format(
    stat.change / 100,
  );
  return t("agentsHome.change.percent", { percent });
}

export function activityFor(activity: AgentActivity | undefined, botId: string) {
  return activity?.data.find((d) => d.botId === botId);
}

const RELATIVE = new Map<string, Intl.RelativeTimeFormat>();

/** "2 hours ago", "yesterday", "3 days ago", in the locale's words. */
export function ago(iso: string, locale: string, now = Date.now()): string {
  let relative = RELATIVE.get(locale);
  if (!relative) {
    relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    RELATIVE.set(locale, relative);
  }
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

/** What an audit entry says, in the locale's words, for the activity list. Unknown actions read generically. */
export function describeActivity(
  entry: AuditEntryResponse,
  names: { agent(id: string): string | undefined },
  t: Translate,
): string {
  const anAgent = t("agentsHome.activity.anAgent");
  const target = entry.target?.type === "bot" ? (names.agent(entry.target.id) ?? anAgent) : "";
  const meta = (entry.meta ?? {}) as Record<string, unknown>;
  const name = String(meta["name"] ?? anAgent);
  const number = typeof meta["number"] === "number" ? meta["number"] : undefined;
  const key = String(meta["key"] ?? t("agentsHome.activity.aSecret"));
  const env = t(meta["env"] === "production" ? "agentsHome.activity.envLive" : "agentsHome.activity.envTest");
  const versioned = (withNumber: MessageKey, without: MessageKey) =>
    number === undefined ? t(without, { target }) : t(withNumber, { target, number });
  switch (entry.action) {
    case "bot.created":
      return t("agentsHome.activity.created", { name: target || name });
    case "bot.published":
      return versioned("agentsHome.activity.publishedVersion", "agentsHome.activity.published");
    case "bot.updated":
      return t("agentsHome.activity.updated", { target });
    case "bot.deleted":
      return t("agentsHome.activity.deleted", { name });
    case "bot.rolled_back":
      return versioned("agentsHome.activity.rolledBackVersion", "agentsHome.activity.rolledBack");
    case "bot.restored":
      return versioned("agentsHome.activity.restoredVersion", "agentsHome.activity.restoredAVersion");
    case "bot.imported":
      return t("agentsHome.activity.imported", { name: String(meta["name"] ?? target ?? anAgent) });
    case "config_var.set":
      return target
        ? t("agentsHome.activity.varSetOn", { key, env, target })
        : t("agentsHome.activity.varSet", { key, env });
    case "config_var.deleted":
      return target
        ? t("agentsHome.activity.varRemovedOn", { key, env, target })
        : t("agentsHome.activity.varRemoved", { key, env });
    case "bot.archived":
      return t("agentsHome.activity.archived", { name });
    case "bot.unarchived":
      return t("agentsHome.activity.unarchived", { name: String(meta["name"] ?? target) });
    case "bot.purged":
      return t("agentsHome.activity.purged", { name });
    case "member.joined":
      return t("agentsHome.activity.memberJoined");
    case "member.access_changed":
      return t("agentsHome.activity.accessChanged");
    case "member.role_changed":
      return t("agentsHome.activity.roleChanged");
    case "member.removed":
      return t("agentsHome.activity.memberRemoved");
    case "invitation.created":
      return t("agentsHome.activity.invited");
    case "api_key.created":
      return t("agentsHome.activity.keyCreated");
    case "api_key.revoked":
      return t("agentsHome.activity.keyRevoked");
    case "secret.written":
      return t("agentsHome.activity.secretWritten");
    case "connection.created":
      return t("agentsHome.activity.connected", { target: target || t("agentsHome.activity.aChannel") });
    case "file.uploaded":
      return t("agentsHome.activity.fileUploaded");
    default:
      // The action's own identifier, made readable; an action added later still says something.
      return entry.action.replace(/[._]/g, " ");
  }
}

/**
 * ADR-090: when an archived agent is deleted for good, as people read it: "in 29 days", "today".
 * Whole days, rounded down, so the line never promises more time than is left.
 */
export function purgeLabel(purgeAtIso: string, t: Translate, now = Date.now()): string {
  const days = Math.floor((Date.parse(purgeAtIso) - now) / 86_400_000);
  if (days <= 0) return t("agentsHome.purge.soon");
  return t("agentsHome.purge.in", { count: days });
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
export function workspaceDays(activity: AgentActivity | undefined, locale: string, days = 7): ChartDay[] {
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
  agency: "agentsHome.plan.capability.agency",
  templates: "agentsHome.plan.capability.templates",
  evaluations: "agentsHome.plan.capability.evaluations",
  whiteLabel: "agentsHome.plan.capability.whiteLabel",
} as const satisfies Record<string, MessageKey>;
const TIER_LABEL = {
  standard: "agentsHome.plan.tier.standard",
  advanced: "agentsHome.plan.tier.advanced",
  premium: "agentsHome.plan.tier.premium",
} as const satisfies Record<string, MessageKey>;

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
  t: Translate,
): { title: string; detail: string; chips: string[] } | null {
  if (!quota) return null;
  const plan = plans?.find((p) => p.key === quota.planKey);
  const name = plan?.name ?? `${quota.planKey.charAt(0).toUpperCase()}${quota.planKey.slice(1)}`;
  const limits = quota.limits;
  if (!quota.enforced || limits === null) {
    return { title: t("agentsHome.plan.title", { name }), detail: t("agentsHome.plan.custom"), chips: [] };
  }
  const agents =
    limits.agents === null
      ? t("agentsHome.plan.unlimitedAgents")
      : t("agentsHome.plan.agents", { count: limits.agents });
  const turns = t("agentsHome.plan.turns", { count: limits.turnsPerMonth });
  const chips: string[] = plan ? [t(TIER_LABEL[plan.capabilities.modelTier])] : [];
  for (const [key, label] of Object.entries(CAPABILITY_LABEL) as [keyof typeof CAPABILITY_LABEL, MessageKey][]) {
    if (plan?.capabilities[key]) chips.push(t(label));
  }
  return { title: t("agentsHome.plan.title", { name }), detail: `${agents} · ${turns}`, chips };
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
