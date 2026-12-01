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
  category: "AI Agent Platform",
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
