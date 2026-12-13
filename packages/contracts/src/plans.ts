import { z } from "zod";
import { PlanId } from "./common";
import { ModelTier } from "./models";
import { PLAN_CATALOG_V1, PlanCapabilities, PlanLimits } from "./plan-limits";

/**
 * The plan catalogue as the API speaks it (ADR-098 §§1–2).
 *
 * Two audiences read plans. Administrators see every version with its lifecycle (`AdminPlan`).
 * Everyone else sees only what is on sale (`PublicPlan`): published and public, with no lifecycle
 * metadata and nothing an administrator typed as a reason.
 */

export const PlanKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/, "A plan key is lower-case letters, digits and underscores, up to 32");
export type PlanKey = z.infer<typeof PlanKey>;

export const PlanStatus = z.enum(["draft", "published", "retired"]);
export type PlanStatus = z.infer<typeof PlanStatus>;

export const PlanInterval = z.enum(["monthly", "annual"]);
export type PlanInterval = z.infer<typeof PlanInterval>;

/** A ceiling on operator error: $1,000,000 in minor units. */
const MAX_AMOUNT_CENTS = 100_000_000;

/** One price: a number of minor units, or "contact sales" — never both, never neither. */
export const PlanPrice = z
  .object({
    amountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).nullable(),
    contactSales: z.boolean(),
  })
  .refine((p) => p.contactSales === (p.amountCents === null), {
    message: "Enter an amount, or choose contact sales",
    path: ["amountCents"],
  });
export type PlanPrice = z.infer<typeof PlanPrice>;

/** A plan's prices. Monthly is required; annual is optional. One currency per plan. */
export const PlanPrices = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/, "A currency is a three-letter ISO code"),
  monthly: PlanPrice,
  annual: PlanPrice.nullable(),
});
export type PlanPrices = z.infer<typeof PlanPrices>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v === "" ? null : v));

/** Everything an administrator edits on a draft. Sent whole: a draft is replaced, not patched. */
export const PlanDraftBody = z.object({
  name: z.string().trim().min(1, "Enter a name").max(100),
  nameAr: optionalText(100),
  description: z.string().trim().max(1000),
  descriptionAr: optionalText(1000),
  limits: PlanLimits,
  capabilities: PlanCapabilities,
  isPublic: z.boolean(),
  sortOrder: z.number().int().min(0).max(10_000),
  prices: PlanPrices,
});
export type PlanDraftBody = z.infer<typeof PlanDraftBody>;

export const CreatePlanRequest = PlanDraftBody.extend({
  // "versions" is a path segment of the admin routes (`/v1/admin/plans/versions/{id}`).
  key: PlanKey.refine((k) => k !== "versions", "That key is reserved"),
});
export type CreatePlanRequest = z.infer<typeof CreatePlanRequest>;

export const RetirePlanRequest = z.object({ reason: z.string().trim().min(8).max(500) });
export type RetirePlanRequest = z.infer<typeof RetirePlanRequest>;

/** One version of a plan, as the Back Office shows it. */
export const AdminPlan = z.object({
  id: PlanId,
  key: PlanKey,
  version: z.number().int().min(1),
  status: PlanStatus,
  revision: z.number().int().min(1),
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string(),
  descriptionAr: z.string().nullable(),
  limits: PlanLimits,
  capabilities: PlanCapabilities,
  isPublic: z.boolean(),
  sortOrder: z.number().int(),
  /** Null only for a stored draft with no monthly price yet, which cannot be published. */
  prices: PlanPrices.nullable(),
  publishedAt: z.coerce.date().nullable(),
  publishedBy: z.string().nullable(),
  retiredAt: z.coerce.date().nullable(),
  retiredBy: z.string().nullable(),
  retiredReason: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type AdminPlan = z.infer<typeof AdminPlan>;

/** One plan key in the catalogue list: what is on sale, what is being edited, and how much history. */
export const PlanFamily = z.object({
  key: PlanKey,
  published: AdminPlan.nullable(),
  draft: AdminPlan.nullable(),
  /** The newest version in any status; the list shows its name when nothing is published. */
  latest: AdminPlan,
  versionCount: z.number().int().min(1),
});
export type PlanFamily = z.infer<typeof PlanFamily>;

export const AdminPlanList = z.object({ plans: z.array(PlanFamily) });
export type AdminPlanList = z.infer<typeof AdminPlanList>;

export const AdminPlanHistory = z.object({ key: PlanKey, versions: z.array(AdminPlan) });
export type AdminPlanHistory = z.infer<typeof AdminPlanHistory>;

/** How many plan keys the catalogue may hold. Bounded, so the admin list needs no pagination. */
export const MAX_PLAN_KEYS = 50;

// Public ----------------------------------------------------------------------------------------

/** What `GET /v1/plans` says about one plan on sale. */
export const PublicPlan = z.object({
  key: PlanKey,
  version: z.number().int().min(1),
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string(),
  descriptionAr: z.string().nullable(),
  limits: PlanLimits,
  capabilities: z.object({
    agency: z.boolean(),
    templates: z.boolean(),
    evaluations: z.boolean(),
    whiteLabel: z.boolean(),
    modelTier: ModelTier,
  }),
  prices: PlanPrices,
});
export type PublicPlan = z.infer<typeof PublicPlan>;

export const PublicPlansResponse = z.object({ plans: z.array(PublicPlan) });
export type PublicPlansResponse = z.infer<typeof PublicPlansResponse>;

/**
 * The catalogue the seed published, in the public shape: what the public site pre-renders and
 * shows when `GET /v1/plans` cannot be reached (ADR-098 §3). Nothing else may read it as the
 * current price list.
 */
export const FALLBACK_PUBLIC_PLANS: readonly PublicPlan[] = PLAN_CATALOG_V1.map((p) => ({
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
