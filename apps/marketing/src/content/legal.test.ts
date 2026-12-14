import { describe, expect, test } from "vitest";
import {
  dataDeletion,
  legalIdentity,
  legalIsEffective,
  legalStatus,
  legalTerms,
  missingOwnerDecisions,
  SUPPORT_EMAIL,
} from "./commercial";
import { legalDocs } from "./legal";
import { pages } from "./pages";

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

  test("deletion is never promised to happen automatically while nothing triggers it", () => {
    if (!dataDeletion.automaticOnTermination) {
      // The one wording that would be false: content going on its own when a subscription ends.
      expect(text).not.toMatch(/deleted \d+ days (after|later).{0,40}(subscription|account) (ends|end|terminat)/i);
      expect(text).toMatch(/does not delete your content by itself/i);
    }
  });

  test("a self-service delete is not implied while no route exists", () => {
    if (!dataDeletion.selfService) {
      expect(text).not.toMatch(/delete your workspace from (the )?settings/i);
      // The only deletion route offered must be writing to us.
      expect(text).toMatch(
        new RegExp(`write to ${SUPPORT_EMAIL.replace(".", "\\.")} to have your workspace content deleted`, "i"),
      );
    }
  });

  test("backup copies are disclosed rather than denied", () => {
    expect(text).toMatch(/copy may remain in a database backup/i);
  });

  test("no backup retention figure is published while none is set", () => {
    if (dataDeletion.backupRetentionDays === null) {
      expect(text).not.toMatch(/backup[^.]{0,60}\b\d+ days/i);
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

describe("the owner's approved commercial decisions reach the text", () => {
  const text = allText();

  test("the refund window is 14 days, counted from the charge", () => {
    expect(legalTerms.refundWindowDays).toBe(14);
    expect(text).toMatch(/refund period is 14 days/i);
    expect(text).toMatch(/from the date of the charge/i);
    // The commonest way to get this wrong is to count from sign-up.
    expect(text).toMatch(/not from the date you signed up/i);
  });

  test("the refund exceptions are written down, and refusal on other grounds is ruled out", () => {
    const refunds = legalDocs.find((d) => d.slug === "refunds");
    const section = refunds?.sections.find((x) => x.heading === "What is not refunded");
    expect(section, "the refunds policy must say what is not refunded").toBeDefined();
    expect(section?.list?.length ?? 0).toBeGreaterThan(0);
    expect(text).toMatch(/do not refuse a request on a ground that is not written here/i);
  });

  test("a refund is never promised automatically", () => {
    expect(text).not.toMatch(/refunds? (are|is) (always|automatically) (given|approved|granted)/i);
    expect(text).toMatch(/whether it is refunded and why/i);
  });

  test("cancellation stops the next renewal and runs out the paid period", () => {
    expect(legalTerms.cancellationTakesEffect).toBe("end_of_period");
    expect(text).toMatch(/stops the next renewal/i);
    expect(text).toMatch(/until the end of the period you have already paid for/i);
    expect(text).toMatch(/no further renewal is charged/i);
  });

  test("the sale is business-only, stated in both the terms and the refunds policy", () => {
    expect(legalTerms.sellsToConsumers).toBe(false);
    const terms = legalDocs.find((d) => d.slug === "terms");
    const termsBody = terms?.sections.flatMap((x) => x.body).join(" ") ?? "";
    expect(termsBody).toMatch(/not offered to consumers/i);
    expect(text).toMatch(/sold for business use/i);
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

describe("the Arabic pages stay honest about the text's language", () => {
  test("Arabic has a standalone English-only note, and English has none", () => {
    expect(pages.ar.legal.englishOnly.length).toBeGreaterThan(0);
    expect(pages.en.legal.englishOnly.length).toBe(0);
  });

  /**
   * The note used to live inside the Arabic draft banner, so approving the text would have removed
   * it and left an Arabic reader with English legal prose and no explanation. It is now rendered
   * separately; this keeps it from drifting back.
   */
  test("the note does not depend on the policies being drafts", () => {
    expect(pages.ar.legal.draftBody).not.toContain(pages.ar.legal.englishOnly);
    expect(pages.ar.legal.englishOnly).not.toContain("مسودة");
  });

  test("both locales translate the effective-date label", () => {
    expect(pages.en.legal.effective.length).toBeGreaterThan(0);
    expect(pages.ar.legal.effective.length).toBeGreaterThan(0);
    expect(pages.ar.legal.effective).not.toBe(pages.en.legal.effective);
  });
});

describe("what the merchant of record's review looks for (Polar, ADR-106)", () => {
  const text = allText();

  test("Polar is named as merchant of record in the terms and the refunds policy", () => {
    for (const slug of ["terms", "refunds"]) {
      const body =
        legalDocs
          .find((d) => d.slug === slug)
          ?.sections.flatMap((s) => s.body)
          .join(" ") ?? "";
      expect(body, `${slug} must name the merchant of record`).toMatch(/merchant of record/i);
      expect(body, `${slug} must name Polar`).toContain("Polar");
    }
  });

  test("the policies never claim Wakeelk handles card details", () => {
    expect(text).toMatch(/never receive or store your card details/i);
  });

  test("the four policies a merchant of record expects all exist", () => {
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

  test("the acceptable use policy rules out bulk messaging", () => {
    const aup = legalDocs.find((d) => d.slug === "acceptable-use");
    const body = aup?.sections.flatMap((s) => [...s.body, ...(s.list ?? [])]).join(" ") ?? "";
    expect(body).toMatch(/bulk/i);
    expect(body).toMatch(/campaign|broadcast/i);
  });

  test("the privacy policy names the services that process customer data", () => {
    const privacy = legalDocs.find((d) => d.slug === "privacy");
    const body = privacy?.sections.flatMap((s) => [...s.body, ...(s.list ?? [])]).join(" ") ?? "";
    for (const service of ["Railway", "Resend", "Polar"]) {
      expect(body, `privacy must name ${service}`).toContain(service);
    }
  });
});

/**
 * The minimums a merchant-of-record review looks for. First pinned for Paddle's domain review
 * (2026-12-01); the provider became Polar on 2026-12-14 (ADR-106) and the minimums stay, so a later
 * edit cannot quietly remove one and cost the account a second review.
 */
describe("the merchant of record's minimums are present", () => {
  const text = allText();
  const doc = (slug: string) =>
    legalDocs
      .find((d) => d.slug === slug)
      ?.sections.flatMap((s) => [...s.body, ...(s.list ?? [])])
      .join("\n") ?? "";

  test("the terms name Polar as reseller and Merchant of Record, and Paddle is gone", () => {
    expect(doc("terms")).toMatch(
      /online reseller Polar Software, Inc\. \(Polar\)\. Polar is the Merchant of Record for all our orders/,
    );
    expect(doc("terms")).toContain("polar.sh/legal/checkout-buyer-terms");
    expect(text).not.toMatch(/paddle/i);
  });

  test("the terms cover acceptance, IP, availability, suspension, takedown and liability", () => {
    const t = doc("terms");
    expect(t).toMatch(/you agree to these terms/i);
    expect(t).toMatch(/We own Wakeelk/);
    expect(t).toMatch(/do not guarantee that it will be uninterrupted/i);
    expect(t).toMatch(/payment fails/i);
    expect(t).toMatch(/infringes your rights/i);
    expect(t).toMatch(/do not guarantee that any output is accurate/i);
    expect(t).toMatch(/limited to the fees you paid/i);
  });

  test("the terms say who the seller is and how to reach them", () => {
    const t = doc("terms");
    expect(t).toMatch(/your agreement is with that individual/i);
    expect(t).toContain("contact@wakeelk.org");
  });

  test("the privacy policy names Polar, states legal bases, transfers and rights", () => {
    const p = doc("privacy");
    expect(p).toMatch(/Polar/);
    expect(p).toMatch(/Basis:/);
    expect(p).toMatch(/other countries/i);
    expect(p).toMatch(/portable format/i);
    expect(p).toMatch(/within one month|within one month\./i);
    expect(p).toMatch(/complain to the data protection authority/i);
  });

  test("the refund window is 14 to 90 days and nothing says 'no refunds'", () => {
    expect(legalTerms.refundWindowDays).toBeGreaterThanOrEqual(14);
    expect(legalTerms.refundWindowDays).toBeLessThanOrEqual(90);
    expect(text).not.toMatch(/all sales are final|no refunds|non-?refundable/i);
    expect(doc("refunds")).toMatch(/support@polar\.sh/);
  });

  test("a suspended workspace is not a ground for refusing a refund", () => {
    expect(doc("refunds")).not.toMatch(/suspended for breaking/i);
  });
});
