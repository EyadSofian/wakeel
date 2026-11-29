/**
 * One knowledge-base document per catalogue entry, from the same JSON the course page loads
 * (`/product_section_1/get_product_info`, public): what the course teaches, who it is for, what it
 * needs, its formats, instructors and certificate. Prices are left out on purpose: they live only in
 * the catalogue table, so the bot can never quote a stale price from a document.
 *
 *   pnpm tsx tools/pilot/engosoft/course-pages.ts   (after catalog.ts)
 *     → docs/pilot/engosoft/private/kb/<code>.md
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CatalogEntry } from "./catalog";
import { MODE_LABELS } from "./catalog";
import { type Course, lecturesMarkdown } from "./lectures";

const SITE = "https://engosoft.com";

type Item = string | { title?: string; text?: string; description?: string };
interface Instructor {
  name: string;
  description?: string;
  specialties?: string;
}
/** The fields of get_product_info this document uses; the route returns many more. */
export interface SiteInfo {
  display_name?: string;
  description_sale?: string;
  learn_items?: Item[];
  tab1_items?: Item[];
  tab5_items?: Item[];
  tab6_items?: Item[];
  feature_items?: Item[];
  attendance_feature_items?: Item[];
  course_duration_text?: string;
  attendance_duration_text?: string;
  course_language_text?: string;
  course_certificate_text?: string;
  attendance_certificate_text?: string;
  instructors?: Instructor[];
  attendance_instructors?: Instructor[];
  certificate_items?: Item[];
  is_recorded_only?: boolean;
  is_attendee_only?: boolean;
  is_exam_simulator?: boolean;
  [key: string]: unknown;
}

const clean = (s: unknown) =>
  typeof s === "string"
    ? s
        .replace(/<[^>]+>/gu, " ")
        .replace(/&nbsp;/gu, " ")
        .replace(/[ \t]+/gu, " ")
        .replace(/\n{3,}/gu, "\n\n")
        .trim()
    : "";

function itemText(i: Item): string {
  if (typeof i === "string") return clean(i);
  const head = clean(i.title ?? i.text);
  const body = clean(i.description);
  return body && body !== "-" ? `${head}: ${body}` : head;
}

function list(title: string, items: Item[] | undefined): string[] {
  const lines = (items ?? []).map(itemText).filter((t) => t && t !== "-");
  return lines.length ? [`## ${title}`, ...lines.map((l) => `- ${l}`), ""] : [];
}

/** The tabs the course page shows as "how you can study" (tab2), skipping placeholder dashes. */
function formats(info: SiteInfo): string[] {
  const out: string[] = [];
  for (let n = 1; n <= 4; n++) {
    const title = clean(info[`tab2_item${n}_title`]);
    const body = clean(info[`tab2_item${n}_description`]);
    if (title && title !== "-") out.push(`- ${title}${body ? `: ${body}` : ""}`);
  }
  return out.length ? ["## طرق الدراسة", ...out, ""] : [];
}

function people(title: string, list: Instructor[] | undefined): string[] {
  if (!list?.length) return [];
  return [
    `## ${title}`,
    ...list.flatMap((p) => [`### ${clean(p.name)}`, clean(p.description), clean(p.specialties), ""]),
  ];
}

export function courseDocument(entry: CatalogEntry, info: SiteInfo, lectures: readonly Course[] = []): string {
  const modes = [...new Set(entry.offerings.map((o) => o.label || MODE_LABELS[o.mode]))];
  return [
    `# ${entry.nameAr}`,
    "",
    `- الاسم بالإنجليزية: ${entry.nameEn}`,
    `- كود الدورة: ${entry.code}`,
    `- النوع: ${entry.kind === "exam_simulator" ? "محاكي اختبار" : "دورة"}`,
    entry.categories.length ? `- التصنيف: ${entry.categories.join("، ")}` : "",
    entry.groups.length ? `- ضمن مجموعة: ${entry.groups.join("، ")}` : "",
    `- طرق الشراء المتاحة: ${modes.join("، ")}`,
    info.course_duration_text ? `- مدة الدراسة المسجلة: ${clean(info.course_duration_text)}` : "",
    info.attendance_duration_text && !info.is_recorded_only
      ? `- مدة الحضور: ${clean(info.attendance_duration_text)}`
      : "",
    info.course_language_text ? `- اللغة: ${clean(info.course_language_text)}` : "",
    info.course_certificate_text ? `- الشهادة: ${clean(info.course_certificate_text)}` : "",
    `- صفحة الدورة: ${entry.url}`,
    "- السعر: لا يُذكر هنا. السعر الوحيد المعتمد يأتي من أداة الأسعار حسب بلد العميل.",
    "",
    clean(info.description_sale) ? `## نبذة\n${clean(info.description_sale)}\n` : "",
    ...list("ماذا ستتعلم", info.learn_items),
    ...list("لمن هذه الدورة", info.tab1_items),
    ...list("المتطلبات", info.tab5_items),
    ...list("الوظائف التي تؤهلك لها", info.tab6_items),
    ...formats(info),
    ...list("مميزات الدراسة المسجلة", info.feature_items),
    ...(info.is_recorded_only ? [] : list("مميزات الحضور", info.attendance_feature_items)),
    ...people("المحاضرون", info.instructors),
    ...list("الشهادة", info.certificate_items),
    ...lectures.map(lecturesMarkdown),
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n")
    .trim();
}

export async function fetchSiteInfo(odooId: number): Promise<SiteInfo> {
  const res = await fetch(`${SITE}/product_section_1/get_product_info?lang=ar_001`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "call",
      params: { product_template_id: odooId, course_type: "recorded", lang: "ar_001" },
    }),
  });
  const body = (await res.json()) as { result?: SiteInfo & { success?: boolean } };
  if (!body.result?.success) throw new Error(`get_product_info failed for template ${odooId}`);
  return body.result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../../../docs/pilot/engosoft/private/", import.meta.url);
  const { entries } = JSON.parse(readFileSync(new URL("catalog.json", root), "utf8")) as { entries: CatalogEntry[] };
  const courses = JSON.parse(readFileSync(new URL("lectures.json", root), "utf8")) as Course[];
  const dir = fileURLToPath(new URL("kb/", root));
  mkdirSync(dir, { recursive: true });
  const used = new Set<number>();
  for (const entry of entries) {
    const variants = new Set(entry.offerings.map((o) => o.variantId));
    const own = courses.filter((c) => c.variantId !== null && variants.has(c.variantId));
    for (const c of own) used.add(c.channelId);
    const info = await fetchSiteInfo(entry.odooId);
    writeFileSync(`${dir}${entry.code}.md`, `${courseDocument(entry, info, own)}\n`);
  }
  // eLearning courses not sold as a website product still answer "what is in lecture N".
  const rest = courses.filter((c) => !used.has(c.channelId) && c.totalLectures > 0);
  for (const c of rest)
    writeFileSync(
      `${dir}elearning-${c.channelId}.md`,
      `# ${c.name}\n\n${c.summary ? `${c.summary}\n\n` : ""}${lecturesMarkdown(c)}\n`,
    );
  console.log(
    `${entries.length} course documents (${used.size} with lectures), ${rest.length} eLearning-only documents → ${dir}`,
  );
}
