import {
  type AdminPlan,
  MODEL_TIERS,
  type ModelTier,
  PlanDraftBody,
  type PlanLimits,
  type PlanPrice,
} from "@wakeel/contracts/browser";

/**
 * The plan editor's model: the form's state, and the two conversions between it and a draft.
 *
 * Pure and framework-free, so the rules an administrator relies on — whole minor units, "no cap"
 * only for agents, optional limits left out rather than stored as zero — are unit-tested without a
 * screen. The form holds strings because inputs do; nothing is a number until `toDraftBody`.
 */

export const CURRENCIES = ["USD", "EUR", "GBP", "SAR", "AED", "EGP"] as const;

/** Limits every plan carries. `agents` alone may be uncapped. */
export const REQUIRED_LIMITS = ["agents", "workspaces", "members", "turnsPerMonth", "storageBytes"] as const;
/** Limits only some plans carry (agency plans); empty means "not part of this plan". */
export const OPTIONAL_LIMITS = [
  "clientWorkspaces",
  "membersPerClientWorkspace",
  "customDomains",
  "concurrentRuns",
] as const;

export type LimitKey = (typeof REQUIRED_LIMITS)[number] | (typeof OPTIONAL_LIMITS)[number];

export const CAPABILITY_FLAGS = ["agency", "templates", "evaluations", "whiteLabel"] as const;
export type CapabilityFlag = (typeof CAPABILITY_FLAGS)[number];

const GB = 1024 ** 3;

export interface PriceForm {
  amount: string;
  contactSales: boolean;
}

export interface PlanForm {
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  currency: string;
  monthly: PriceForm;
  annualOffered: boolean;
  annual: PriceForm;
  /** Storage is edited in GB; every other limit is a count. */
  limits: Record<LimitKey, string>;
  agentsUncapped: boolean;
  capabilities: Record<CapabilityFlag, boolean>;
  modelTier: ModelTier;
  isPublic: boolean;
  sortOrder: string;
}

/** Major units as an administrator types them, from minor units. */
export const majorOf = (cents: number | null): string =>
  cents === null ? "" : (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

/** Minor units from what was typed, or NaN when it is not a non-negative amount with at most two decimals. */
export function centsOf(text: string): number {
  const trimmed = text.trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}

const priceForm = (price: PlanPrice | null): PriceForm => ({
  amount: price === null ? "" : majorOf(price.amountCents),
  contactSales: price?.contactSales ?? false,
});

export function formOf(plan: AdminPlan): PlanForm {
  const l = plan.limits;
  const count = (v: number | undefined | null) => (v === undefined || v === null ? "" : String(v));
  return {
    name: plan.name,
    nameAr: plan.nameAr ?? "",
    description: plan.description,
    descriptionAr: plan.descriptionAr ?? "",
    currency: plan.prices?.currency ?? "USD",
    monthly: priceForm(plan.prices?.monthly ?? null),
    annualOffered: plan.prices?.annual != null,
    annual: priceForm(plan.prices?.annual ?? null),
    limits: {
      agents: count(l.agents),
      workspaces: count(l.workspaces),
      members: count(l.members),
      turnsPerMonth: count(l.turnsPerMonth),
      storageBytes: String(Number((l.storageBytes / GB).toFixed(2))),
      clientWorkspaces: count(l.clientWorkspaces),
      membersPerClientWorkspace: count(l.membersPerClientWorkspace),
      customDomains: count(l.customDomains),
      concurrentRuns: count(l.concurrentRuns),
    },
    agentsUncapped: l.agents === null,
    capabilities: {
      agency: plan.capabilities.agency,
      templates: plan.capabilities.templates,
      evaluations: plan.capabilities.evaluations,
      whiteLabel: plan.capabilities.whiteLabel,
    },
    modelTier: plan.capabilities.modelTier,
    isPublic: plan.isPublic,
    sortOrder: String(plan.sortOrder),
  };
}

/** A whole number from a field, or NaN. Blank is NaN too: the schema then names the field. */
const wholeOf = (text: string): number => (/^\d{1,12}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

const priceOf = (p: PriceForm): PlanPrice =>
  p.contactSales ? { amountCents: null, contactSales: true } : { amountCents: centsOf(p.amount), contactSales: false };

/**
 * The request body for this form, validated by the same schema the server uses. A failure names
 * fields by their schema path (`limits.members`, `prices.monthly.amountCents`), which the editor
 * maps back onto its inputs.
 */
export function toDraftBody(form: PlanForm) {
  const limits: Record<string, number | null> = {};
  for (const key of REQUIRED_LIMITS) limits[key] = wholeOf(form.limits[key]);
  if (form.agentsUncapped) limits["agents"] = null;
  const storageGb = Number(form.limits.storageBytes.trim());
  limits["storageBytes"] =
    form.limits.storageBytes.trim() !== "" && Number.isFinite(storageGb) && storageGb >= 0
      ? Math.round(storageGb * GB)
      : Number.NaN;
  for (const key of OPTIONAL_LIMITS) if (form.limits[key].trim() !== "") limits[key] = wholeOf(form.limits[key]);

  return PlanDraftBody.safeParse({
    name: form.name,
    nameAr: form.nameAr,
    description: form.description,
    descriptionAr: form.descriptionAr,
    limits: limits as PlanLimits,
    capabilities: { ...form.capabilities, modelTier: form.modelTier },
    isPublic: form.isPublic,
    sortOrder: wholeOf(form.sortOrder),
    prices: {
      currency: form.currency,
      monthly: priceOf(form.monthly),
      annual: form.annualOffered ? priceOf(form.annual) : null,
    },
  });
}

/** The first error message per schema path; the editor shows its own localised sentence per path. */
export function fieldErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const path = issue.path.map(String).join(".");
    out[path] ??= issue.message;
  }
  return out;
}

/** The percentage an annual price saves against twelve monthly ones, or null when either is a quote. */
export function annualSaving(monthly: PlanPrice, annual: PlanPrice | null): number | null {
  if (annual === null || monthly.amountCents === null || annual.amountCents === null) return null;
  const full = monthly.amountCents * 12;
  if (full === 0) return null;
  return Math.round(((full - annual.amountCents) / full) * 1000) / 10;
}

/** One line of "what publishing changes": a field path, the value on sale now, and the draft's. */
export interface Change {
  field: string;
  from: unknown;
  to: unknown;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What would change for new customers if `draft` were published over `current`. Compared field by
 * field on the stored values, so the confirmation says exactly what moves and nothing else. The
 * values stay raw; the dialog formats them in the interface language.
 */
export function changesBetween(current: AdminPlan | null, draft: AdminPlan): Change[] {
  if (current === null) return [];
  const changes: Change[] = [];
  const compare = (field: string, from: unknown, to: unknown) => {
    if (!same(from, to)) changes.push({ field, from, to });
  };
  compare("name", current.name, draft.name);
  compare("nameAr", current.nameAr, draft.nameAr);
  compare("description", current.description, draft.description);
  compare("descriptionAr", current.descriptionAr, draft.descriptionAr);
  compare("prices.currency", current.prices?.currency, draft.prices?.currency);
  compare("prices.monthly", current.prices?.monthly, draft.prices?.monthly);
  compare("prices.annual", current.prices?.annual, draft.prices?.annual);
  for (const key of [...REQUIRED_LIMITS, ...OPTIONAL_LIMITS]) {
    compare(`limits.${key}`, current.limits[key], draft.limits[key]);
  }
  for (const key of CAPABILITY_FLAGS)
    compare(`capabilities.${key}`, current.capabilities[key], draft.capabilities[key]);
  compare("capabilities.modelTier", current.capabilities.modelTier, draft.capabilities.modelTier);
  compare("isPublic", current.isPublic, draft.isPublic);
  compare("sortOrder", current.sortOrder, draft.sortOrder);
  return changes;
}

/** A sensible starting point for a brand-new plan: the smallest seeded plan's limits. */
export function blankPlanBody(key: string, name: string) {
  return {
    key,
    name,
    nameAr: null,
    description: "",
    descriptionAr: null,
    limits: { agents: 5, workspaces: 1, members: 5, turnsPerMonth: 10_000, storageBytes: 2 * GB },
    capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: MODEL_TIERS[0] },
    isPublic: false,
    sortOrder: 100,
    prices: { currency: "USD", monthly: { amountCents: 0, contactSales: false }, annual: null },
  };
}
