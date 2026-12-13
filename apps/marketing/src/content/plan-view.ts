import type { LivePlan, LivePrice } from "./live-plans";
import { type AllowanceSpec, type CatalogPlan, catalog, type PlanFeature, type Text } from "./plans";

/**
 * A plan as the pricing sheet and the comparison draw it: the site's words for its key, with the
 * catalogue's numbers (ADR-098 §3). The order and the set of plans are the catalogue's.
 *
 * A plan the catalogue publishes but the site has no words for still shows: with its catalogue name
 * and description, its allowances and no feature list. A plan the site has words for but the
 * catalogue does not publish is not shown.
 */
export interface PlanView extends Omit<CatalogPlan, "id" | "allowances"> {
  id: string;
  /** False for a catalogue plan the site has no copy for. */
  known: boolean;
  price: { currency: string; monthly: LivePrice; annual: LivePrice | null };
  allowances: readonly { label: Text; value: number | null; unit?: Text }[];
}

const GB = 1024 ** 3;

const GENERIC_ALLOWANCES: readonly AllowanceSpec[] = [
  { label: { en: "AI agents", ar: "وكيل ذكي" }, limit: "agents" },
  { label: { en: "Workspaces", ar: "مساحات عمل" }, limit: "workspaces" },
  { label: { en: "Team members", ar: "أعضاء الفريق" }, limit: "members" },
  { label: { en: "AI turns a month", ar: "رد ذكي شهريًا" }, limit: "turnsPerMonth" },
  { label: { en: "Storage", ar: "مساحة تخزين" }, limit: "storageBytes", unit: { en: "GB", ar: "جيجابايت" } },
];

function allowancesOf(specs: readonly AllowanceSpec[], live: LivePlan) {
  return specs.flatMap((a) => {
    const raw = live.limits[a.limit];
    if (raw === undefined) return [];
    const value = raw === null ? null : a.limit === "storageBytes" ? Number((raw / GB).toFixed(2)) : raw;
    return [{ label: a.label, value, ...(a.unit ? { unit: a.unit } : {}) }];
  });
}

export function planViews(live: readonly LivePlan[]): PlanView[] {
  return live.map((plan): PlanView => {
    const copy = catalog.find((c) => c.id === plan.key);
    const price = plan.prices;
    if (copy !== undefined) {
      return { ...copy, id: copy.id, known: true, price, allowances: allowancesOf(copy.allowances, plan) };
    }
    const name = { en: plan.name, ar: plan.nameAr ?? plan.name };
    return {
      id: plan.key,
      known: false,
      name,
      audience: { en: plan.description, ar: plan.descriptionAr ?? plan.description },
      features: [],
      support: { en: "Email support", ar: "دعم عبر البريد" },
      cta: { label: { en: "Talk to us", ar: "تواصل معنا" }, topic: "starter" },
      price,
      allowances: allowancesOf(GENERIC_ALLOWANCES, plan),
    };
  });
}

/** Every feature a plan has, its own and the ones it inherits, in sheet order. */
export function featuresOf(plan: PlanView, all: readonly PlanView[]): readonly PlanFeature[] {
  const parent = plan.inherits ? all.find((p) => p.id === plan.inherits) : undefined;
  return [...(parent ? featuresOf(parent, all) : []), ...plan.features];
}
