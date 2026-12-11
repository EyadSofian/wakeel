import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApiError } from "./api/client";
import { applyLocaleToDocument, detectLocale, LocaleProvider } from "./i18n";
import { router } from "./router";

document.title = `${BRAND.name} back office`;

// The locale the user last chose, shared with the Studio. The boot script in index.html has
// already put it on <html>; resolving it again keeps React's first render in step with the page.
const initialLocale = detectLocale(navigator.languages);
applyLocaleToDocument(initialLocale);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      /*
       * A problem from the api is an answer, not a blip. Retrying a 403 only delays the screen
       * that explains it, and on this application 403 is a normal answer rather than a fault.
       */
      retry: (count, error) =>
        !(error instanceof ApiError && error.problem.status > 0 && error.problem.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

createRoot(root).render(
  <StrictMode>
    <LocaleProvider initial={initialLocale}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </LocaleProvider>
  </StrictMode>,
);
