/**
 * The website knowledge beyond single courses: the FAQ (engosoft.com/website/faq/json), the track
 * landing pages (BIM, mechanical, electrical, CMRP), company and policy pages, and one document per
 * track (the website's course categories) and per package ("حزم دورات …", the Brand attribute in Odoo)
 * listing the courses inside it with their formats. Prices stay out, as in the course documents.
 *
 *   pnpm tsx tools/pilot/engosoft/site-pages.ts   (after catalog.ts)
 *     → docs/pilot/engosoft/private/kb/site-*.md and package-*.md
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CatalogEntry } from "./catalog";

const SITE = "https://engosoft.com";

/** Landing and policy pages from the sitemap that describe tracks, the company and how to buy. */
export const SITE_PAGES = [
  { slug: "bim-track", title: "مسار BIM" },
  { slug: "mechanical-track", title: "المسار الاحترافي للهندسة الميكانيكية" },
  { slug: "electrical", title: "مسار التصميمات الكهربائية" },
  { slug: "cmrp", title: "شهادة CMRP" },
  { slug: "cmrp-prep", title: "التحضير لشهادة CMRP" },
  { slug: "about-us", title: "عن إنجوسوفت" },
  { slug: "contact-us", title: "تواصل مع إنجوسوفت" },
  { slug: "terms-and-conditions", title: "الشروط والأحكام" },
] as const;

const decode = (s: string) =>
  s
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">");

/**
 * The readable text of a page's <main>: headings and list items on their own lines, scripts, styles
 * and forms dropped. Odoo pages repeat the whole course menu in the header; <main> leaves it out.
 */
export function pageText(html: string): string {
  const main = /<main[^>]*>([\s\S]*)<\/main>/u.exec(html)?.[1] ?? html;
  return decode(
    main
      .replace(/<(script|style|form|svg|noscript)\b[\s\S]*?<\/\1>/gu, " ")
      .replace(/<h([1-4])[^>]*>/gu, (_, n: string) => `\n\n${"#".repeat(Number(n) + 1)} `)
      .replace(/<(li)[^>]*>/gu, "\n- ")
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/section)[^>]*>/gu, "\n")
      .replace(/<[^>]+>/gu, " "),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/gu, " ").trim())
    .filter((l, i, all) => l !== "" && l !== "-" && l !== all[i - 1])
    .join("\n");
}

export interface Faq {
  categories: { category: string; faqs: { question: string; answer: string }[] }[];
}

export function faqDocument(faq: Faq): string {
  return [
    "# الأسئلة الشائعة في إنجوسوفت",
    `- المصدر: ${SITE}/website/faq`,
    "",
    ...faq.categories.flatMap((c) => [
      `## ${c.category.trim()}`,
      ...c.faqs.flatMap((f) => [`### ${f.question.trim()}`, pageText(f.answer), ""]),
    ]),
  ].join("\n");
}

/** One document per package: the courses the website groups under it, with their formats and pages. */
export function packageDocuments(entries: readonly CatalogEntry[]): { name: string; text: string }[] {
  const groups = new Map<string, CatalogEntry[]>();
  for (const e of entries) for (const g of e.groups) groups.set(g, [...(groups.get(g) ?? []), e]);
  return [...groups].map(([name, courses]) => ({
    name,
    text: [
      `# باقة ${name}`,
      "",
      `الباقة تضم ${courses.length} دورة على موقع إنجوسوفت. سعر كل دورة يظهر في بطاقتها، ولا يوجد هنا سعر للباقة كاملة.`,
      "",
      "## الدورات في الباقة",
      ...courses.map(
        (c) =>
          `- ${c.nameAr} (${c.nameEn}) — كود ${c.code} — ${[...new Set(c.offerings.map((o) => o.label))].join("، ")} — ${c.url}`,
      ),
    ].join("\n"),
  }));
}

/**
 * One document per track: the website's course categories (التصميم الداخلي والديكور، ميكانيكا، كهرباء،
 * المدني والإنشائي، دورات الـ BIM …), each with every course listed under it and how it is sold.
 */
export function trackDocuments(entries: readonly CatalogEntry[]): { name: string; text: string }[] {
  const tracks = new Map<string, CatalogEntry[]>();
  for (const e of entries) for (const t of e.categories) tracks.set(t, [...(tracks.get(t) ?? []), e]);
  return [...tracks].map(([name, courses]) => ({
    name,
    text: [
      `# مسار ${name}`,
      "",
      `مسار ${name} على موقع إنجوسوفت يضم ${courses.length} دورة. لكل دورة طرق الدراسة المتاحة لها: مسجّلة، أو حضور أونلاين مباشر، أو حضور في مقر الرياض.`,
      "",
      "## دورات المسار",
      ...courses.map(
        (c) =>
          `- ${c.nameAr} (${c.nameEn}) — كود ${c.code} — ${[...new Set(c.offerings.map((o) => o.label))].join("، ")} — ${c.url}`,
      ),
    ].join("\n"),
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const priv = new URL("../../../docs/pilot/engosoft/private/", import.meta.url);
  const dir = fileURLToPath(new URL("kb/", priv));
  mkdirSync(dir, { recursive: true });
  const faq = (await (await fetch(`${SITE}/website/faq/json`)).json()) as Faq;
  writeFileSync(`${dir}site-faq.md`, `${faqDocument(faq)}\n`);
  for (const page of SITE_PAGES) {
    const html = await (await fetch(`${SITE}/${page.slug}`)).text();
    writeFileSync(
      `${dir}site-${page.slug}.md`,
      `# ${page.title}\n- المصدر: ${SITE}/${page.slug}\n\n${pageText(html)}\n`,
    );
  }
  const { entries } = JSON.parse(readFileSync(new URL("catalog.json", priv), "utf8")) as { entries: CatalogEntry[] };
  const packages = packageDocuments(entries);
  for (const [i, p] of packages.entries()) writeFileSync(`${dir}package-${i + 1}.md`, `${p.text}\n`);
  const tracks = trackDocuments(entries);
  for (const [i, t] of tracks.entries()) writeFileSync(`${dir}track-${i + 1}.md`, `${t.text}\n`);
  console.log(
    `FAQ (${faq.categories.reduce((n, c) => n + c.faqs.length, 0)} answers), ${SITE_PAGES.length} pages, ${tracks.length} tracks, ${packages.length} packages → ${dir}`,
  );
}
