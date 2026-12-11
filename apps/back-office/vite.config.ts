import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Where `pnpm dev` runs the api. */
const API_URL = process.env["BACK_OFFICE_API_URL"] ?? process.env["STUDIO_API_URL"] ?? "http://127.0.0.1:3000";

/**
 * The Back Office (ADR-078 §10).
 *
 * Served at `/admin` on the Studio's own origin, which is the security-relevant part: the
 * better-auth session cookie is already first-party there, so `requireStudioOrigin` and the
 * existing CSRF token keep working and no new cross-origin surface is created. A separate
 * subdomain would need the cookie widened to `.wakeelk.org`, handing every subdomain the session.
 *
 * It is still a separate bundle, so administrative screens are not shipped to customers. That is
 * defence in depth and nothing more: authority is decided on the server by `requireAdmin`.
 */
export default defineConfig({
  base: "/admin/",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    // Matching the Studio: Vite's default CSS target rewrites :dir(rtl) as :lang(ar…), which never
    // matches content whose direction comes from dir="auto" (design system §6).
    cssTarget: ["chrome120", "edge120", "firefox128", "safari16.4"],
  },
  server: { host: "127.0.0.1", port: 5174, strictPort: true, proxy: { "/v1": API_URL } },
  preview: { host: "127.0.0.1", port: 4174, strictPort: true, proxy: { "/v1": API_URL } },
});
