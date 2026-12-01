import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Static, pre-rendered marketing site (ADR-076). `scripts/prerender.ts` turns the SSR build into HTML files. */
export default defineConfig({
  plugins: [react()],
  // One stylesheet: pages are pre-rendered HTML, so every page's CSS must be in <head> before any
  // script runs. Split route CSS would only arrive with the route's lazy chunk (a flash of unstyled page).
  // Built files live under /site-assets/ because the site shares wakeelk.org with the Studio, whose own
  // Vite build owns /assets/ (apps/studio/Caddyfile routes the site's paths here).
  build: {
    assetsDir: "site-assets",
    cssCodeSplit: false,
    cssTarget: ["chrome120", "edge120", "firefox128", "safari16.4"],
  },
  server: { host: "127.0.0.1", port: 5180, strictPort: true },
});
