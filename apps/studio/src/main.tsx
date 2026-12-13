import "./styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { IconDefaults } from "@wakeel/ui";
import { createQueryClient } from "@wakeel/web/query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyLocaleToDocument, detectLocale, loadCatalogue, StudioLocaleProvider } from "./i18n";
import { router } from "./router";

document.title = `${BRAND.name} Studio`;

// The locale the user last chose. The boot script in index.html has already put it on <html>;
// resolving it again here keeps React's first render in step with what is already on screen.
const initialLocale = detectLocale(navigator.languages);
applyLocaleToDocument(initialLocale);

const queryClient = createQueryClient();

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");
const mount = root;
// An Arabic session fetches its catalogue (its own chunk) before the first render, so the first
// frame is already Arabic; an English session starts at once.
void loadCatalogue(initialLocale).then(() =>
  createRoot(mount).render(
    <StrictMode>
      <StudioLocaleProvider initial={initialLocale}>
        <QueryClientProvider client={queryClient}>
          <IconDefaults>
            <RouterProvider router={router} />
          </IconDefaults>
        </QueryClientProvider>
      </StudioLocaleProvider>
    </StrictMode>,
  ),
);
