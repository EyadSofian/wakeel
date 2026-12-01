import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { Layout } from "./components/layout/Layout";
import { alternatePath, LocaleProvider } from "./i18n";
import { notFoundFor, type RouteDef, routes } from "./routes";

export { missingOwnerDecisions } from "./content/commercial";
export { SITE } from "./routes";

export function allRoutes(): RouteDef[] {
  return [...routes(), notFoundFor("en"), notFoundFor("ar")];
}

/** The other-language twin of a route, when it exists. */
export function alternateOf(route: RouteDef): string | null {
  const twin = alternatePath(route.path);
  return routes().some((r) => r.path === twin) ? twin : null;
}

/** Renders one route to HTML for scripts/prerender.ts. */
export async function render(route: RouteDef): Promise<{ html: string; jsonLd: Record<string, unknown>[] }> {
  const page = await route.render();
  const html = renderToString(
    <StrictMode>
      <LocaleProvider locale={route.locale}>
        <Layout path={route.path}>{page}</Layout>
      </LocaleProvider>
    </StrictMode>,
  );
  const jsonLd = route.jsonLd ? await route.jsonLd() : [];
  return { html, jsonLd };
}
