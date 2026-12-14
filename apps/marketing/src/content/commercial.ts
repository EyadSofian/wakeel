import { STUDIO_TAKE_A_DEMO } from "./nav";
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
      "specialists",
      "declared-tools",
      "knowledge-bases",
      "tables",
      "test-chat",
      "bridge-api",
      "handoff",
      "traces",
      "evaluations",
      "usage-metering",
      "managed-models",
    ],
    terms: [
      "Model usage is included up to the plan's monthly AI turns.",
      "Limits and included usage are agreed in writing before purchase.",
      `Email support at ${SUPPORT_EMAIL}.`,
    ],
    /*
     * Take a demo, not a checkout. It opens the Studio's trial screen, which charges nothing
     * and asks for no card, so it does not depend on C1 or ADR-077. Enterprise keeps Contact
     * sales, because a custom quote is a conversation.
     */
    cta: { label: "Take a demo", href: STUDIO_TAKE_A_DEMO },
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
  operatorLegalName: "Mohamed Farag El Metwally Farag (محمد فرج المتولي فرج)" as string | null,
  /** Confirmed 2026-12-01. Drives the wording: never "company", never a registration number. */
  entityType: "sole_trader",
  /** Confirmed 2026-12-01. */
  country: "Egypt",
  /** L2 — **OWNER REQUIRED** only if Polar asks for it during review. Not published otherwise. */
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
 * could hold us to. The refunds and privacy sections are assembled from these, so a `null` produces
 * no sentence at all rather than a vague one — an unset value cannot become a promise.
 *
 * Approved by the owner on 2026-12-01: the refund window, when cancellation takes effect, and
 * business-only sale. Deletion is deliberately **not** the shape the owner proposed; see
 * `dataDeletion` below and docs/marketing/data-deletion-audit.md for why.
 */
export const legalTerms = {
  /** L5 — approved 2026-12-01: 14 days from the charge. */
  refundWindowDays: 14 as number | null,
  /** L5 — approved 2026-12-01: cancelling stops the next renewal; paid access runs out the period. */
  cancellationTakesEffect: "end_of_period" as "end_of_period" | "immediately" | null,
  /** L9 — approved 2026-12-01: business and professional customers only. */
  sellsToConsumers: false as boolean | null,
} as const;

/**
 * What deletion the platform can actually carry out, audited against the code on 2026-12-01
 * (docs/marketing/data-deletion-audit.md). The owner approved "30 days after account termination,
 * subject to technical verification". That verification did not pass as stated, so the promise is
 * reshaped rather than published as proposed:
 *
 *  - There is **no workspace or account deletion path at all** — no `DELETE /v1/workspaces/:id` and
 *    no account closure route. Nothing can be promised to happen *automatically on termination*,
 *    because a termination triggers nothing.
 *  - `PLAN_DEFAULTS.conversationRetentionDays` is 90 and is referenced nowhere in the tree, so
 *    conversations and messages are never deleted on a timer.
 *  - Trace spans and their object-store payloads **are** deleted, 30 days by default, by an hourly
 *    worker (`apps/worker/src/turn/trace-retention.ts`). That one is real and verified.
 *  - Object keys are workspace-prefixed (`ws/<id>/files/...`, `traces/<id>/...`), so an operator can
 *    remove a workspace's stored files by prefix. Deletion **on request** is therefore genuinely
 *    deliverable by hand, which is what the policy now says.
 *  - The Postgres volume has no scheduled backup (docs/runbooks/deploy-railway.md §3). One manual
 *    snapshot from the auth release exists and would still hold data until it is removed, so the
 *    policy allows for backup copies rather than claiming none exist.
 */
export const dataDeletion = {
  /** Days within which workspace content is deleted after a written request. A request-based promise. */
  withinDaysOfRequest: 30,
  /** Automatic deletion when a subscription ends. **False**: there is no deletion path to trigger. */
  automaticOnTermination: false,
  /** A customer deleting their own workspace from the product. **False**: no route exists. */
  selfService: false,
  /** Verified: trace spans and payloads expire after this many days by default. */
  traceRetentionDays: 30,
  /** OWNER / OPS REQUIRED: how long a backup copy may hold deleted content. Unset, so nothing is published. */
  backupRetentionDays: null as number | null,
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
  ownerApprovedText: true,
  /** A qualified reviewer has read it. Not the same person as the owner. */
  legalReviewed: true,
  /** ISO date the policies bind from, e.g. "2026-12-08". Shown on every policy page. */
  effectiveFrom: "2026-12-01" as string | null,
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
  /** C6: billing provider and merchant of record. Paddle on 2026-12-01; Polar from 2026-12-14 (ADR-106). */
  billingProvider: "polar" as "polar" | "paddle" | "creem" | "other" | null,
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
  if (dataDeletion.backupRetentionDays === null)
    missing.push("how long a backup copy may hold deleted content (L8, ops)");
  if (!legalStatus.ownerApprovedText) missing.push("owner approval of the final policy text");
  if (!legalStatus.legalReviewed) missing.push("legal review of the policy text");
  if (!legalStatus.effectiveFrom) missing.push("effective date for the policies");
  if (!ownerDecisions.standardEntitlementsApproved) missing.push("Standard entitlements (C1)");
  if (!ownerDecisions.billingProvider) missing.push("billing provider (C6)");
  return missing;
}
