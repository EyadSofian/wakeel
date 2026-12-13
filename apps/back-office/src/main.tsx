import "./styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { createQueryClient } from "@wakeel/web/query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyLocaleToDocument, CATALOGUES, detectLocale, LocaleProvider } from "./i18n";
import { router } from "./router";

document.title = `${BRAND.name} back office`;

// The locale the user last chose, shared with the Studio. The boot script in index.html has
// already put it on <html>; resolving it again keeps React's first render in step with the page.
const initialLocale = detectLocale(navigator.languages);
applyLocaleToDocument(initialLocale);

const queryClient = createQueryClient();

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

createRoot(root).render(
  <StrictMode>
    <LocaleProvider catalogues={CATALOGUES} initial={initialLocale}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </LocaleProvider>
  </StrictMode>,
);
