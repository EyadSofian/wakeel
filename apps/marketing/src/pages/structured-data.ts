import { BRAND } from "@wakeel/config/brand";
import type { Faq } from "../content/platform";
import { SITE } from "../routes";

/**
 * Structured data, only where accurate (owner brief §9): no ratings, no offers until checkout exists,
 * and no Organization, because the operator is an individual and not an incorporated company.
 */
export function homeJsonLd(): Record<string, unknown>[] {
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: BRAND.name,
      alternateName: BRAND.nameAr,
      url: `${SITE}/`,
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: BRAND.name,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: `${SITE}/`,
      description: "A hosted platform for building, running and debugging conversational AI agents.",
    },
  ];
}

export function faqJsonLd(faqs: readonly Faq[]): Record<string, unknown>[] {
  if (faqs.length === 0) return [];
  return [
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];
}
