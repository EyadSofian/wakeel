import type { ReactElement } from "react";
import { legalIsEffective } from "./content/commercial";
import { integrations } from "./content/integrations";
import { legalDocs } from "./content/legal";
import { featuresFor, integrationFor, solutionsFor } from "./content/localized";
import { pages } from "./content/pages";
import { LOCALES, type Locale, localePath } from "./i18n";

export interface RouteDef {
  /** Always with a trailing slash; Arabic pages start with /ar/. */
  path: string;
  locale: Locale;
  title: string;
  description: string;
  render: () => Promise<ReactElement>;
  /** Kept out of search engines even in production (drafts). */
  draft?: boolean;
  /** Structured data, only where it is accurate. */
  jsonLd?: () => Promise<Record<string, unknown>[]>;
}

export const SITE = "https://wakeelk.org";

function routesFor(l: Locale): RouteDef[] {
  const m = pages[l].meta;
  const at = (path: string) => localePath(l, path);
  const def = (
    path: string,
    meta: readonly string[],
    render: RouteDef["render"],
    extra?: Partial<RouteDef>,
  ): RouteDef => ({
    path: at(path),
    locale: l,
    title: meta[0] ?? "",
    description: meta[1] ?? "",
    render,
    ...extra,
  });
  const brand = l === "ar" ? "وكيلك" : "Wakeelk";
  return [
    def(
      "/",
      m.home,
      async () => {
        const { HomePage } = await import("./pages/Home");
        return <HomePage />;
      },
      { jsonLd: async () => (await import("./pages/structured-data")).homeJsonLd() },
    ),
    def("/platform/", m.platform, async () => {
      const { PlatformPage } = await import("./pages/Platform");
      return <PlatformPage />;
    }),
    ...featuresFor(l).map((f) =>
      def(
        `/platform/${f.slug}/`,
        [`${f.name} — ${brand}`, f.lead],
        async () => {
          const { FeaturePage } = await import("./pages/Feature");
          return <FeaturePage slug={f.slug} />;
        },
        { jsonLd: async () => (await import("./pages/structured-data")).faqJsonLd(f.faqs) },
      ),
    ),
    def("/solutions/", m.solutions, async () => {
      const { SolutionsPage } = await import("./pages/Solutions");
      return <SolutionsPage />;
    }),
    ...solutionsFor(l).map((x) =>
      def(`/solutions/${x.slug}/`, [`${x.name} — ${brand}`, x.lead], async () => {
        const { SolutionPage } = await import("./pages/Solution");
        return <SolutionPage slug={x.slug} />;
      }),
    ),
    def("/integrations/", m.integrations, async () => {
      const { IntegrationsPage } = await import("./pages/Integrations");
      return <IntegrationsPage view="all" />;
    }),
    def("/integrations/channels/", m.channels, async () => {
      const { IntegrationsPage } = await import("./pages/Integrations");
      return <IntegrationsPage view="channels" />;
    }),
    def("/integrations/llm-providers/", m.models, async () => {
      const { IntegrationsPage } = await import("./pages/Integrations");
      return <IntegrationsPage view="models" />;
    }),
    ...integrations
      .filter((i) => i.detail)
      .map((i) =>
        def(`/integrations/${i.id}/`, [`${i.name} — ${brand}`, integrationFor(l, i).summary], async () => {
          const { IntegrationPage } = await import("./pages/Integration");
          return <IntegrationPage id={i.id} />;
        }),
      ),
    def(
      "/pricing/",
      m.pricing,
      async () => {
        const { PricingPage } = await import("./pages/Pricing");
        return <PricingPage />;
      },
      {
        jsonLd: async () => {
          const { faqsFor } = await import("./content/localized");
          return (await import("./pages/structured-data")).faqJsonLd(faqsFor(l).pricing);
        },
      },
    ),
    def("/security/", m.security, async () => {
      const { SecurityPage } = await import("./pages/Security");
      return <SecurityPage />;
    }),
    def("/about/", m.about, async () => {
      const { AboutPage } = await import("./pages/About");
      return <AboutPage />;
    }),
    def("/contact/", m.contact, async () => {
      const { ContactPage } = await import("./pages/Contact");
      return <ContactPage />;
    }),
    def("/legal/", m.legal, async () => {
      const { LegalIndexPage } = await import("./pages/Legal");
      return <LegalIndexPage />;
    }),
    ...legalDocs.map((d) =>
      def(
        `/legal/${d.slug}/`,
        [`${d.title} — ${brand}`, d.summary],
        async () => {
          const { LegalDocPage } = await import("./pages/Legal");
          return <LegalDocPage slug={d.slug} />;
        },
        // Policies are indexable once they bind; before that they stay out of search.
        { draft: !legalIsEffective() },
      ),
    ),
  ];
}

export function routes(): RouteDef[] {
  return LOCALES.flatMap(routesFor);
}

export function notFoundFor(l: Locale): RouteDef {
  const meta = pages[l].meta.notFound;
  return {
    path: l === "ar" ? "/ar/404/" : "/404/",
    locale: l,
    title: meta[0] ?? "",
    description: meta[1] ?? "",
    draft: true,
    render: async () => {
      const { NotFoundPage } = await import("./pages/NotFound");
      return <NotFoundPage />;
    },
  };
}

export function normalisePath(pathname: string): string {
  const p = pathname.replace(/\/index\.html$/, "/");
  return p.endsWith("/") ? p : `${p}/`;
}

export function findRoute(pathname: string): RouteDef {
  const p = normalisePath(pathname);
  const found = routes().find((r) => r.path === p);
  if (found) return found;
  return notFoundFor(p.startsWith("/ar/") ? "ar" : "en");
}
