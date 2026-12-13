import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApiError } from "./api/client";
import { applyLocaleToDocument, detectLocale, LocaleProvider, loadCatalogue } from "./i18n";
import { router } from "./router";

document.title = `${BRAND.name} Studio`;

// The locale the user last chose. The boot script in index.html has already put it on <html>;
// resolving it again here keeps React's first render in step with what is already on screen.
const initialLocale = detectLocale(navigator.languages);
applyLocaleToDocument(initialLocale);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A problem from the api is an answer, not a blip: retrying a 403 or 404 only delays it.
      retry: (count, error) =>
        !(error instanceof ApiError && error.problem.status > 0 && error.problem.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");
const mount = root;
// An Arabic session fetches its catalogue (its own chunk) before the first render, so the first
// frame is already Arabic; an English session starts at once.
void loadCatalogue(initialLocale).then(() =>
  createRoot(mount).render(
    <StrictMode>
      <LocaleProvider initial={initialLocale}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </LocaleProvider>
    </StrictMode>,
  ),
);
