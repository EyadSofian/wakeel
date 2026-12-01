/** Content in the visitor's locale. English modules are the source; Arabic ones mirror their shape. */
import { type Locale, useT } from "../i18n";
import { CATEGORY_AR, DETAIL_AR, methodAr, STATUS_HELP_AR, STATUS_LABEL_AR, summaryAr } from "./ar/integrations";
import { claimsAr, generalFaqsAr, heroPhrasesAr, plansAr, pricingFaqsAr } from "./ar/misc";
import { featuresAr } from "./ar/platform";
import { solutionsAr } from "./ar/solutions";
import { claim } from "./claims";
import type { Plan } from "./commercial";
import { generalFaqs, pricingFaqs } from "./faq";
import { heroPhrases } from "./hero";
import {
  type Integration,
  type IntegrationCategory,
  type IntegrationStatus,
  STATUS_HELP,
  STATUS_LABEL,
} from "./integrations";
import { features } from "./platform";
import { solutions } from "./solutions";
import { strings } from "./strings";

export const useStrings = () => useT(strings);

export const featuresFor = (l: Locale) => (l === "ar" ? featuresAr : features);
export const solutionsFor = (l: Locale) => (l === "ar" ? solutionsAr : solutions);
export const heroFor = (l: Locale) => (l === "ar" ? heroPhrasesAr : heroPhrases);
export const faqsFor = (l: Locale) =>
  l === "ar" ? { general: generalFaqsAr, pricing: pricingFaqsAr } : { general: generalFaqs, pricing: pricingFaqs };

export function claimFor(l: Locale, id: string): { name: string; wording: string } {
  const c = claim(id);
  if (l === "ar") return claimsAr[id] ?? { name: c.name, wording: c.wording };
  return { name: c.name, wording: c.wording };
}

export function planFor(
  l: Locale,
  plan: Plan,
): { name: string; summary: string; terms: readonly string[]; cta: string } {
  const a = l === "ar" ? plansAr[plan.id] : undefined;
  return a ?? { name: plan.name, summary: plan.summary, terms: plan.terms, cta: plan.cta.label };
}

export const categoryLabel = (l: Locale, c: IntegrationCategory) => (l === "ar" ? CATEGORY_AR[c] : c);
export const statusLabel = (l: Locale, s: IntegrationStatus) => (l === "ar" ? STATUS_LABEL_AR[s] : STATUS_LABEL[s]);
export const statusHelp = (l: Locale, s: IntegrationStatus) => (l === "ar" ? STATUS_HELP_AR[s] : STATUS_HELP[s]);

export function integrationFor(l: Locale, i: Integration) {
  if (l === "en") return { summary: i.summary, method: i.method, detail: i.detail };
  return { summary: summaryAr(i), method: methodAr(i), detail: i.detail ? (DETAIL_AR[i.id] ?? i.detail) : undefined };
}
