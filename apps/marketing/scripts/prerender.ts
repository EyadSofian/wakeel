/**
 * Writes one static HTML file per route from the SSR build (ADR-076), plus sitemap.xml and robots.txt.
 *
 *   tsx scripts/prerender.ts               preview build: every page noindex, robots disallows all
 *   tsx scripts/prerender.ts --production  indexable; policy drafts stay noindex (owner, 2026-12-01)
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "dist");
const production = process.argv.includes("--production");

interface Route {
  path: string;
  locale: "en" | "ar";
  title: string;
  description: string;
  draft?: boolean;
}
interface ServerEntry {
  allRoutes(): Route[];
  render(route: Route): Promise<{ html: string; jsonLd: Record<string, unknown>[] }>;
  alternateOf(route: Route): string | null;
  missingOwnerDecisions(): string[];
  SITE: string;
}

const entry = (await import(pathToFileURL(join(root, "dist-ssr", "entry-server.js")).href)) as ServerEntry;

// The owner put the site in search on 2026-12-01 with these still open (ADR-076, fourth amendment).
// They no longer block the build; the pages they affect are drafts, which stay noindex and say so.
if (production) {
  const missing = entry.missingOwnerDecisions();
  if (missing.length > 0) {
    process.stderr.write(
      `Open owner decisions (policy drafts stay noindex):\n${missing.map((m) => `  - ${m}`).join("\n")}\n`,
    );
  }
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// JSON inside <script> must not be able to close the tag.
const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

const template = await readFile(join(dist, "index.html"), "utf8");
if (!template.includes("<!--app-->") || !template.includes("<!--head-->")) {
  throw new Error("dist/index.html has no <!--app--> or <!--head--> marker; run vite build first.");
}

const routes = entry.allRoutes();
const indexable: string[] = [];

for (const route of routes) {
  const { html, jsonLd } = await entry.render(route);
  const is404 = route.path.endsWith("/404/");
  const url = `${entry.SITE}${is404 ? "/" : route.path}`;
  const twin = is404 ? null : entry.alternateOf(route);
  const enPath = route.locale === "en" ? route.path : twin;
  const arPath = route.locale === "ar" ? route.path : twin;
  const noindex = !production || route.draft;
  if (!noindex) indexable.push(url);
  const head = [
    `<meta name="description" content="${escapeHtml(route.description)}" />`,
    is404 ? "" : `<link rel="canonical" href="${url}" />`,
    enPath && arPath ? `<link rel="alternate" hreflang="en" href="${entry.SITE}${enPath}" />` : "",
    enPath && arPath ? `<link rel="alternate" hreflang="ar" href="${entry.SITE}${arPath}" />` : "",
    enPath && arPath ? `<link rel="alternate" hreflang="x-default" href="${entry.SITE}${enPath}" />` : "",
    `<meta property="og:locale" content="${route.locale === "ar" ? "ar_EG" : "en_US"}" />`,
    noindex ? `<meta name="robots" content="noindex, nofollow" />` : "",
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${route.locale === "ar" ? "وكيلك" : "Wakeelk"}" />`,
    `<meta property="og:title" content="${escapeHtml(route.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(route.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${entry.SITE}/brand/wakeelk-logo.png" />`,
    `<meta property="og:image:width" content="1254" />`,
    `<meta property="og:image:height" content="1254" />`,
    `<meta name="twitter:card" content="summary" />`,
    ...jsonLd.map((d) => `<script type="application/ld+json">${safeJson(d)}</script>`),
  ]
    .filter(Boolean)
    .join("\n    ");
  const page = template
    .replace(/<html lang="en"/, `<html lang="${route.locale}" dir="${route.locale === "ar" ? "rtl" : "ltr"}"`)
    .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(route.title)}</title>`)
    .replace("<!--head-->", head)
    .replace("<!--app-->", html);
  const file = is404
    ? join(dist, route.locale === "ar" ? "ar/404.html" : "404.html")
    : join(dist, route.path, "index.html");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, page);
}

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexable.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>
`;
await writeFile(join(dist, "sitemap.xml"), sitemap);
await writeFile(
  join(dist, "robots.txt"),
  production ? `User-agent: *\nAllow: /\n\nSitemap: ${entry.SITE}/sitemap.xml\n` : "User-agent: *\nDisallow: /\n",
);
await rm(join(root, "dist-ssr"), { recursive: true, force: true });

process.stdout.write(
  `Pre-rendered ${routes.length} pages (${production ? "production" : "preview: noindex"}); ${indexable.length} in the sitemap.\n`,
);
