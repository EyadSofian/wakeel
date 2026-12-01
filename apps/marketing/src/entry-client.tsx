import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { Layout } from "./components/layout/Layout";
import { LocaleProvider } from "./i18n";
import { findRoute } from "./routes";
import "./styles/base.css";

/**
 * Each page is static HTML from scripts/prerender.ts; this hydrates it so menus, the hero, the
 * pricing switch and the integrations search work. In `vite dev` there is no HTML yet, so it renders.
 */
async function boot() {
  const root = document.getElementById("root");
  if (!root) return;
  const route = findRoute(window.location.pathname);
  const page = await route.render();
  const app = (
    <StrictMode>
      <LocaleProvider locale={route.locale}>
        <Layout path={route.path}>{page}</Layout>
      </LocaleProvider>
    </StrictMode>
  );
  if (root.hasChildNodes()) {
    hydrateRoot(root, app);
  } else {
    document.title = route.title;
    document.documentElement.lang = route.locale;
    document.documentElement.dir = route.locale === "ar" ? "rtl" : "ltr";
    createRoot(root).render(app);
  }
}

void boot();
