import { SEEDED_CATALOG } from "@wakeel/contracts/plan-catalog";
import { useEffect, useState } from "react";

/**
 * The plans on sale, as the public site shows them (ADR-098 §3).
 *
 * The numbers — price, allowances, order, which plans exist — come from the Back Office catalogue
 * through `GET /v1/plans`. The words stay in `plans.ts`, keyed by plan key, because they are
 * marketing copy with honesty tests.
 *
 * The pre-rendered page uses the seeded catalogue (`PLAN_CATALOG_V1`, from `plan-catalog`), which is a real published
 * price list. After load, the page asks the API once, and if the answer parses and differs, the
 * figures update in place. Any failure leaves the seeded prices on screen and tells the visitor
 * nothing, because there is nothing for them to do about it.
 *
 * The answer is checked here by hand rather than with the contracts' zod schema, to keep zod out of
 * the public site's bundle. `live-plans.test.ts` proves this check accepts exactly what the schema
 * accepts for every fixture, so the two cannot drift silently.
 */

export interface LivePrice {
  amountCents: number | null;
  contactSales: boolean;
}

export interface LivePlan {
  key: string;
  version: number;
  name: string;
  nameAr: string | null;
  description: string;
  descriptionAr: string | null;
  limits: {
    agents: number | null;
    workspaces: number;
    members: number;
    turnsPerMonth: number;
    storageBytes: number;
    clientWorkspaces?: number;
    membersPerClientWorkspace?: number;
    customDomains?: number;
    concurrentRuns?: number;
  };
  capabilities: {
    agency: boolean;
    templates: boolean;
    evaluations: boolean;
    whiteLabel: boolean;
    modelTier: "standard" | "advanced" | "premium";
  };
  prices: { currency: string; monthly: LivePrice; annual: LivePrice | null };
}

/** The seeded catalogue in the public shape: what the page renders before, or without, the API. */
export const FALLBACK_PLANS: readonly LivePlan[] = SEEDED_CATALOG.map((p) => ({
  key: p.key,
  version: 1,
  name: p.name,
  nameAr: null,
  description: "",
  descriptionAr: null,
  limits: { ...p.limits },
  capabilities: { ...p.capabilities },
  prices: {
    currency: "USD",
    monthly: { amountCents: p.monthlyCents, contactSales: false },
    annual: { amountCents: p.annualCents, contactSales: false },
  },
}));

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown) => v === null || isText(v);

function isPrice(v: unknown): v is LivePrice {
  if (!isObject(v) || typeof v["contactSales"] !== "boolean") return false;
  const amount = v["amountCents"];
  return v["contactSales"] ? amount === null : isCount(amount);
}

const OPTIONAL_LIMITS = ["clientWorkspaces", "membersPerClientWorkspace", "customDomains", "concurrentRuns"] as const;

function isPlan(v: unknown): v is LivePlan {
  if (!isObject(v)) return false;
  const { limits, prices } = v;
  if (!isText(v["key"]) || !/^[a-z][a-z0-9_]{0,31}$/.test(v["key"]) || !isCount(v["version"])) return false;
  if (
    !isText(v["name"]) ||
    !isTextOrNull(v["nameAr"]) ||
    !isText(v["description"]) ||
    !isTextOrNull(v["descriptionAr"])
  )
    return false;
  if (!isObject(limits) || !(limits["agents"] === null || isCount(limits["agents"]))) return false;
  for (const k of ["workspaces", "members", "turnsPerMonth", "storageBytes"]) if (!isCount(limits[k])) return false;
  for (const k of OPTIONAL_LIMITS) if (limits[k] !== undefined && !isCount(limits[k])) return false;
  const caps = v["capabilities"];
  if (!isObject(caps)) return false;
  for (const k of ["agency", "templates", "evaluations", "whiteLabel"]) if (typeof caps[k] !== "boolean") return false;
  if (!["standard", "advanced", "premium"].includes(caps["modelTier"] as string)) return false;
  if (!isObject(prices) || !isText(prices["currency"]) || !/^[A-Z]{3}$/.test(prices["currency"])) return false;
  return isPrice(prices["monthly"]) && (prices["annual"] === null || isPrice(prices["annual"]));
}

/** The plans in a `GET /v1/plans` answer, or null when the answer is not one. */
export function parsePlans(body: unknown): LivePlan[] | null {
  if (!isObject(body) || !Array.isArray(body["plans"])) return null;
  return body["plans"].every(isPlan) ? (body["plans"] as LivePlan[]) : null;
}

/** How long the page waits for the API before keeping the seeded prices. */
const TIMEOUT_MS = 4_000;

/** One request per page load, shared by every component that shows prices. */
let request: Promise<LivePlan[] | null> | undefined;

function fetchPlans(): Promise<LivePlan[] | null> {
  request ??= (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch("/v1/plans", { signal: controller.signal, headers: { accept: "application/json" } });
      return res.ok ? parsePlans(await res.json()) : null;
    } catch {
      // Offline, blocked, slow or an older API: the seeded prices are real prices; keep them.
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();
  return request;
}

/** The plans to render, and whether they are the catalogue's answer rather than the seeded copy. */
export interface LiveCatalog {
  plans: readonly LivePlan[];
  /**
   * True once `GET /v1/plans` answered with plans. Only then does the page know the keys the api
   * sells, so only then does it offer to buy one (ADR-077 §6); before, or without, it keeps the
   * seeded prices and today's calls to action.
   */
  live: boolean;
}

const SEEDED: LiveCatalog = { plans: FALLBACK_PLANS, live: false };

/**
 * The catalogue to render. Starts with the seeded catalogue, so the server-rendered HTML and the
 * first client render agree (no hydration mismatch), then swaps in the live list once it arrives.
 */
export function useLiveCatalog(): LiveCatalog {
  const [catalog, setCatalog] = useState<LiveCatalog>(SEEDED);
  useEffect(() => {
    let live = true;
    void fetchPlans().then((fresh) => {
      if (!live || fresh === null || fresh.length === 0) return;
      // Same figures as the seed: keep the same array, so nothing re-renders for prices.
      const plans = JSON.stringify(fresh) === JSON.stringify(FALLBACK_PLANS) ? FALLBACK_PLANS : fresh;
      setCatalog({ plans, live: true });
    });
    return () => {
      live = false;
    };
  }, []);
  return catalog;
}

/** The plans to render: the seeded catalogue first, then the live list once it arrives. */
export function useLivePlans(): readonly LivePlan[] {
  return useLiveCatalog().plans;
}
