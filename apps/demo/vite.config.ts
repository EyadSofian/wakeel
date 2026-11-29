import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Where `pnpm dev` runs the demo server, which holds the bridge key (ADR-061). */
const SERVER_URL = process.env["DEMO_SERVER_URL"] ?? "http://127.0.0.1:4700";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Relative asset paths: the page is served under /try/<token>/, and the token is not known at build time.
  base: "./",
  build: { cssTarget: ["chrome120", "edge120", "firefox128", "safari16.4"] },
  server: { host: "127.0.0.1", port: 5174, strictPort: true, proxy: { "/try": SERVER_URL } },
});
