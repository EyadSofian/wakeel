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

/**
 * Who is selling, as the policies must state it. Confirmed by the owner on 2026-12-01: Wakeelk is
 * operated by **one individual trading on their own account**, not an incorporated company, from
 * Egypt. Nothing here may be guessed: a legal identity is either the owner's verified answer or
 * `null`. A placeholder in `operatorLegalName` would put a false name in a contract, so the policies
 * stay drafts instead (see `legalStatus`), and `docs/marketing/legal-review-notes.md` L1 says where
 * the real name has to come from.
 */
export const legalIdentity = {
  /** L1 — **OWNER REQUIRED.** The operator's full legal name, exactly as it must appear in a contract. */
  operatorLegalName: null as string | null,
  /** Confirmed 2026-12-01. Drives the wording: never "company", never a registration number. */
  entityType: "sole_trader",
  /** Confirmed 2026-12-01. */
  country: "Egypt",
  /** L2 — **OWNER REQUIRED** only if Paddle asks for it during verification. Not published otherwise. */
  businessAddress: null as string | null,
  /** L3 — drafted from `country` and awaiting the owner's approval with the rest of the text. */
  governingLaw: "Egypt",
} as const;

/** Where mail to and from Wakeelk goes. Confirmed by the owner on 2026-12-01. */
export const SUPPORT_EMAIL_CONFIRMED = "contact@wakeelk.org";
/** Resend sends account mail from this address; it is not a reply-to. */
export const TRANSACTIONAL_EMAIL = "accounts@notify.wakeelk.org";

/**
 * The commercial terms the policies state as promises. Each is a number or a mechanic a customer
 * could hold us to, so each is the owner's to set and `null` until then. The refunds policy renders
 * a sentence only for the ones that are set, which is why an unset value cannot become a promise.
 */
export const legalTerms = {
  /** L5 — **OWNER REQUIRED.** Days after a charge within which a refund is given. */
  refundWindowDays: null as number | null,
  /** L5 — **OWNER REQUIRED.** Whether cancelling ends access at the period's end or at once. */
  cancellationTakesEffect: null as "end_of_period" | "immediately" | null,
  /** L9 — **OWNER REQUIRED.** Selling to consumers brings statutory rights that change this text. */
  sellsToConsumers: null as boolean | null,
  /** L8 — **OWNER REQUIRED.** Days after a subscription ends before content is deleted. */
  contentDeletedAfterDays: null as number | null,
} as const;

/**
 * Whether the policies are in effect. Three separate things have to be true, and they are separate
 * on purpose: the text has to be correct (`ownerApprovedText`), somebody qualified has to have read
 * it (`legalReviewed`), and it has to have a date from which it binds (`effectiveFrom`). Approving
 * the text is not the same as reviewing it, and neither is the same as publishing it.
 *
 * While any of them is unset the pages carry the draft notice and stay `noindex`. Setting them is
 * the owner's single action; nothing else in the site has to change.
 */
export const legalStatus = {
  /** The owner has read the final text and accepts it as Wakeelk's terms. */
  ownerApprovedText: false,
  /** A qualified reviewer has read it. Not the same person as the owner. */
  legalReviewed: false,
  /** ISO date the policies bind from, e.g. "2026-12-08". Shown on every policy page. */
  effectiveFrom: null as string | null,
} as const;

/**
 * True only when the policies may be presented as binding. Every condition is required: an
 * approved text with no operator name still names nobody, and a named operator with unapproved
 * text is still a draft.
 */
export function legalIsEffective(): boolean {
  return (
    legalIdentity.operatorLegalName !== null &&
    legalStatus.ownerApprovedText &&
    legalStatus.legalReviewed &&
    legalStatus.effectiveFrom !== null
  );
}

/** Owner decisions still open. They no longer block the build; the pages they affect stay drafts. */
export const ownerDecisions = {
  /** C8: now tracked in `legalIdentity.operatorLegalName`; kept here so one call lists everything. */
  get legalOperatorName(): string | null {
    return legalIdentity.operatorLegalName;
  },
  /** C1: written confirmation that the Standard capabilities above are commercially included. */
  standardEntitlementsApproved: false,
  /** C6: billing provider and merchant of record. Owner named Paddle on 2026-12-01. */
  billingProvider: "paddle" as "paddle" | "creem" | "other" | null,
  /** C7: refund and cancellation terms approved by the owner and reviewed. */
  get refundTermsApproved(): boolean {
    return legalTerms.refundWindowDays !== null && legalTerms.cancellationTakesEffect !== null;
  },
  /** Legal drafts reviewed by a qualified person. */
  get legalReviewed(): boolean {
    return legalStatus.legalReviewed;
  },
} as const;

export function missingOwnerDecisions(): string[] {
  const missing: string[] = [];
  if (!legalIdentity.operatorLegalName) missing.push("operator's legal name (L1, C8)");
  if (legalTerms.refundWindowDays === null) missing.push("refund window in days (L5, C7)");
  if (legalTerms.cancellationTakesEffect === null) missing.push("when cancellation takes effect (L5, C7)");
  if (legalTerms.sellsToConsumers === null) missing.push("whether customers include consumers (L9)");
  if (legalTerms.contentDeletedAfterDays === null)
    missing.push("content deletion period after a subscription ends (L8)");
  if (!legalStatus.ownerApprovedText) missing.push("owner approval of the final policy text");
  if (!legalStatus.legalReviewed) missing.push("legal review of the policy text");
  if (!legalStatus.effectiveFrom) missing.push("effective date for the policies");
  if (!ownerDecisions.standardEntitlementsApproved) missing.push("Standard entitlements (C1)");
  if (!ownerDecisions.billingProvider) missing.push("billing provider (C6)");
  return missing;
}
