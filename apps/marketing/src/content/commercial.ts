/**
 * The one commercial configuration (docs/marketing/commercial-decisions.md). Pricing cards, the
 * comparison, FAQ answers and structured data read from here. Fields typed `| null` are owner
 * decisions: a production build refuses to run while any of them is null (scripts/prerender.ts).
 */

export type Billing = "monthly" | "annual";

export interface FixedPrice {
  kind: "fixed";
  currency: "USD";
  monthly: number;
  /** Exact annual discount, as a fraction. */
  annualDiscount: number;
}

export interface QuotePrice {
  kind: "quote";
}

export interface Plan {
  id: "standard" | "enterprise";
  name: string;
  summary: string;
  price: FixedPrice | QuotePrice;
  /** Capabilities shown on the card. Each id must exist in the claims registry. */
  capabilities: readonly string[];
  /** Shown as "Everything in <plan>" above the terms. */
  inherits?: "standard";
  /** Plain-text points that are not product capabilities (support, terms). */
  terms: readonly string[];
  cta: { label: string; href: string };
}

export const SUPPORT_EMAIL = "contact@wakeelk.org";

export const plans: readonly Plan[] = [
  {
    id: "standard",
    name: "Standard",
    summary: "The full Wakeelk workbench for a team building and running its own agents.",
    price: { kind: "fixed", currency: "USD", monthly: 600, annualDiscount: 0.05 },
    capabilities: [
      "studio",
      "autonomous-node",
      "knowledge-bases",
      "tables",
      "emulator",
      "bridge-api",
      "handoff",
      "traces",
      "evaluations",
      "usage-metering",
      "byok",
    ],
    terms: [
      "Model provider charges are separate: you use your own model keys.",
      "Limits and included usage are agreed in writing before purchase.",
      `Email support at ${SUPPORT_EMAIL}.`,
    ],
    cta: { label: "Book a demo", href: "/contact/?topic=standard" },
  },
  {
    id: "enterprise",
    name: "Enterprise",
    summary: "For organisations with specific capacity, deployment, integration or review requirements.",
    price: { kind: "quote" },
    capabilities: [],
    inherits: "standard",
    terms: [
      "Capacity and deployment requirements discussed with you",
      "Onboarding and support scope agreed in writing",
      "Integration requirements reviewed before quoting",
      "Invoiced billing and security questionnaire on request",
    ],
    cta: { label: "Contact sales", href: "/contact/?topic=enterprise" },
  },
];

/** Owner decisions still open. `null` blocks a production build. */
export const ownerDecisions = {
  /** C8: the individual operator's legal name as it must appear in the terms. */
  legalOperatorName: null as string | null,
  /** C1: written confirmation that the Standard capabilities above are commercially included. */
  standardEntitlementsApproved: false,
  /** C6: billing provider and merchant of record. */
  billingProvider: null as "paddle" | "creem" | "other" | null,
  /** C7: refund and cancellation terms approved by the owner and reviewed. */
  refundTermsApproved: false,
  /** Legal drafts reviewed by a qualified person. */
  legalReviewed: false,
} as const;

export function missingOwnerDecisions(): string[] {
  const missing: string[] = [];
  if (!ownerDecisions.legalOperatorName) missing.push("legal operator name (C8)");
  if (!ownerDecisions.standardEntitlementsApproved) missing.push("Standard entitlements (C1)");
  if (!ownerDecisions.billingProvider) missing.push("billing provider (C6)");
  if (!ownerDecisions.refundTermsApproved) missing.push("refund terms (C7)");
  if (!ownerDecisions.legalReviewed) missing.push("legal review of the policy drafts");
  return missing;
}
