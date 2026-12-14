/**
 * Public identity is centralized here. The technical code name and its public API contracts remain
 * `wakeel` for compatibility; see ADR-054.
 *
 * Browser-safe: no Node imports.
 */
export const BRAND = {
  /** Shown to users: sign-in page, page titles, emails. */
  name: "Wakeelk",
  nameAr: "وكيلك",
  domain: "wakeelk.org",
  /**
   * Where a customer writes to a person. The mailbox is on Hostinger and is read by people, so it
   * belongs anywhere a human reply is expected: the website, support and billing.
   *
   * It is deliberately not the sender of account email. Those come from the transactional provider
   * as accounts@notify.wakeelk.org, on a subdomain, so a problem with marketing or bulk reputation
   * can never take password resets down with it.
   *
   * Verification and password reset carry no reply-to at all. They are security messages: a reply
   * to one is not a conversation anybody should be waiting on, and inviting one would be a promise
   * that nothing is set up to keep. A template that genuinely expects an answer sets this itself.
   */
  contactEmail: "contact@wakeelk.org",
  category: "AI Agent Platform",
  /**
   * Who sells, as the terms state it (apps/marketing legalIdentity, owner-confirmed 2026-12-01): a
   * sole trader in Egypt. Printed on invoices next to Polar, the merchant of record (ADR-106).
   */
  operator: { legalName: "Mohamed Farag El Metwally Farag", country: "Egypt" },
  /** The approved artwork is PNG; mark and favicon are cropped display variants. */
  logo: {
    primary: "/brand/wakeelk-logo.png",
    mark: "/brand/wakeelk-mark.png",
    /* Same artwork, re-encoded at display resolution (ADR-066 B1): 44 KB instead of 435 KB. */
    markSmall: "/brand/wakeelk-mark-160.png",
    /* For displays dense enough to notice; chosen by srcset, not downloaded otherwise. */
    markSmall2x: "/brand/wakeelk-mark-320.png",
    favicon: "/brand/wakeelk-favicon.png",
  },
  /** Package scope, CLI name and the prefix of public contract names (headers, key prefixes). */
  codeName: "wakeel",
  /**
   * What a problem document puts in `type`.
   *
   * This was `https://docs.{{PLATFORM_DOMAIN}}/errors/<code>` — a template nobody ever filled in,
   * so every error the api returned, in production, named a host that does not exist. A URN says
   * which error this is without promising a page to read, which is the honest version of what we
   * can offer today. When a documentation site exists, point this at it: the shape of `type` is
   * opaque to clients and only ever compared for equality.
   */
  errorTypeBase: "urn:wakeelk:error",
} as const;
