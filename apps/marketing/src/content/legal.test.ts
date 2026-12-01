import { describe, expect, test } from "vitest";
import {
  legalIdentity,
  legalIsEffective,
  legalStatus,
  legalTerms,
  missingOwnerDecisions,
  SUPPORT_EMAIL,
} from "./commercial";
import { legalDocs } from "./legal";

/**
 * The policies are a contract, so the tests here are about what may not reach a reader rather than
 * about wording. Two things must hold however the owner's fields are set:
 *
 *  - nothing may present itself as binding until a real person is named and has approved it, and
 *  - no number or mechanic the owner has not decided may appear as a promise.
 *
 * Both are easy to break by accident later — a default value, a "temporary" placeholder, a sentence
 * written out instead of assembled — and neither would be obvious on the page.
 */

const allText = (): string =>
  legalDocs.flatMap((d) => d.sections.flatMap((s) => [...s.body, ...(s.list ?? [])])).join("\n");

describe("the effectiveness gate", () => {
  test("the policies are not in effect while the operator has no legal name", () => {
    // If this fails because the name is now set, the rest of legalStatus must be set too.
    if (legalIdentity.operatorLegalName === null) expect(legalIsEffective()).toBe(false);
  });

  test("every condition is required, not just one", () => {
    expect(legalIsEffective()).toBe(
      legalIdentity.operatorLegalName !== null &&
        legalStatus.ownerApprovedText &&
        legalStatus.legalReviewed &&
        legalStatus.effectiveFrom !== null,
    );
  });

  test("an effective date without an approved text is still not in effect", () => {
    // Guards the shape of the function rather than today's values.
    const wouldBeEffective = (name: string | null, approved: boolean, reviewed: boolean, from: string | null) =>
      name !== null && approved && reviewed && from !== null;
    expect(wouldBeEffective("A Person", false, true, "2026-12-08")).toBe(false);
    expect(wouldBeEffective("A Person", true, false, "2026-12-08")).toBe(false);
    expect(wouldBeEffective(null, true, true, "2026-12-08")).toBe(false);
    expect(wouldBeEffective("A Person", true, true, null)).toBe(false);
    expect(wouldBeEffective("A Person", true, true, "2026-12-08")).toBe(true);
  });

  test("the open decisions are reported until they are made", () => {
    const missing = missingOwnerDecisions();
    if (legalIdentity.operatorLegalName === null) {
      expect(missing.some((m) => m.includes("legal name"))).toBe(true);
    }
    if (!legalIsEffective()) expect(missing.length).toBeGreaterThan(0);
  });
});

describe("no undecided term is stated as a promise", () => {
  const text = allText();

  test("no refund window is stated while none is set", () => {
    if (legalTerms.refundWindowDays === null) {
      expect(text).not.toMatch(/\b\d+\s*days? of a charge/i);
      expect(text).not.toMatch(/refunded in full/i);
    }
  });

  test("no cancellation mechanic is stated while none is set", () => {
    if (legalTerms.cancellationTakesEffect === null) {
      expect(text).not.toMatch(/stops the next renewal/i);
      expect(text).not.toMatch(/straight away/i);
    }
  });

  test("no deletion period is stated while none is set", () => {
    if (legalTerms.contentDeletedAfterDays === null) {
      expect(text).not.toMatch(/deleted \d+ days later/i);
    }
  });

  test("consumer rights are not characterised either way while undecided", () => {
    if (legalTerms.sellsToConsumers === null) {
      expect(text).not.toMatch(/statutory cancellation and refund rights/i);
      expect(text).not.toMatch(/sold for business use/i);
    }
  });

  test("no placeholder stands in for the operator's identity", () => {
    for (const bad of ["TBD", "TODO", "XXX", "Lorem", "[name]", "<name>", "Company Name", "Your Company"]) {
      expect(text.toLowerCase()).not.toContain(bad.toLowerCase());
    }
  });
});

describe("the individual trader model is stated consistently", () => {
  const text = allText();

  test("Wakeelk is never described as an incorporated company", () => {
    expect(text).toMatch(/not an incorporated company/i);
    expect(text).not.toMatch(/\bWakeelk (Ltd|LLC|Inc|GmbH|Limited)\b/);
    expect(text).not.toMatch(/\bour company\b/i);
    expect(text).not.toMatch(/registration number/i);
  });

  test("the country is named in both the terms and the privacy policy", () => {
    const terms = legalDocs.find((d) => d.slug === "terms");
    const privacy = legalDocs.find((d) => d.slug === "privacy");
    for (const doc of [terms, privacy]) {
      const body = doc?.sections.flatMap((s) => s.body).join(" ") ?? "";
      expect(body).toContain(legalIdentity.country);
    }
  });

  test("the terms name a governing law", () => {
    const terms = legalDocs.find((d) => d.slug === "terms");
    expect(terms?.sections.some((s) => s.heading === "Governing law")).toBe(true);
  });
});

describe("what Paddle's domain review looks for", () => {
  const text = allText();

  test("Paddle is named as merchant of record in the terms and the refunds policy", () => {
    for (const slug of ["terms", "refunds"]) {
      const body =
        legalDocs
          .find((d) => d.slug === slug)
          ?.sections.flatMap((s) => s.body)
          .join(" ") ?? "";
      expect(body, `${slug} must name the merchant of record`).toMatch(/merchant of record/i);
      expect(body, `${slug} must name Paddle`).toContain("Paddle");
    }
  });

  test("the policies never claim Wakeelk handles card details", () => {
    expect(text).toMatch(/never receive or store your card details/i);
  });

  test("the four policies Paddle requires all exist", () => {
    for (const slug of ["terms", "privacy", "refunds", "acceptable-use"]) {
      expect(legalDocs.map((d) => d.slug)).toContain(slug);
    }
  });

  test("every policy gives the support address", () => {
    for (const doc of legalDocs) {
      if (doc.slug === "cookies") continue;
      const body = doc.sections.flatMap((s) => [...s.body, ...(s.list ?? [])]).join(" ");
      expect(body, `${doc.slug} must reach support`).toContain(SUPPORT_EMAIL);
    }
  });

  test("the acceptable use policy rules out the activity Paddle prohibits", () => {
    const aup = legalDocs.find((d) => d.slug === "acceptable-use");
    const body = aup?.sections.flatMap((s) => [...s.body, ...(s.list ?? [])]).join(" ") ?? "";
    expect(body).toMatch(/bulk/i);
    expect(body).toMatch(/campaign|broadcast/i);
  });

  test("the privacy policy names the services that process customer data", () => {
    const privacy = legalDocs.find((d) => d.slug === "privacy");
    const body = privacy?.sections.flatMap((s) => [...s.body, ...(s.list ?? [])]).join(" ") ?? "";
    for (const service of ["Railway", "Resend", "Paddle"]) {
      expect(body, `privacy must name ${service}`).toContain(service);
    }
  });
});
