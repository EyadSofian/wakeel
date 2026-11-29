/**
 * Each course's lectures, from the eLearning courses that engosoft.com publishes (slide.channel and
 * its slides): sections in order, every lecture's title, length and whether it is a free preview.
 * A channel linked to a website product joins that course's document; the others become their own.
 *
 *   pnpm tsx tools/pilot/engosoft/lectures.ts   (after catalog.ts, before course-pages.ts)
 *     → docs/pilot/engosoft/private/lectures.json
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { connectOdoo, type Odoo, odooConfigFromEnv } from "./odoo";

type Many2one = [number, string] | false;

export interface RawChannel {
  id: number;
  name: string;
  product_id: Many2one;
  website_url: string;
  total_slides: number;
  total_time: number;
  description_short: string | false;
}
export interface RawSlide {
  id: number;
  channel_id: Many2one;
  name: string;
  sequence: number;
  is_category: boolean;
  completion_time: number;
  is_preview: boolean;
}

export interface Lecture {
  number: number;
  title: string;
  /** Odoo stores hours; minutes read better. */
  minutes: number;
  freePreview: boolean;
}
export interface Course {
  channelId: number;
  name: string;
  url: string;
  /** The website product's variant id, when the channel is sold as a course. */
  variantId: number | null;
  totalLectures: number;
  totalHours: number;
  summary: string;
  sections: { title: string; lectures: Lecture[] }[];
}

/** Groups a channel's slides into its sections, in the order the website shows them. */
export function buildCourse(channel: RawChannel, slides: readonly RawSlide[]): Course {
  const sorted = [...slides].sort((a, b) => a.sequence - b.sequence || a.id - b.id);
  const sections: Course["sections"] = [];
  let n = 0;
  for (const s of sorted) {
    if (s.is_category) {
      sections.push({ title: s.name.trim(), lectures: [] });
      continue;
    }
    if (sections.length === 0) sections.push({ title: "", lectures: [] });
    n++;
    sections.at(-1)?.lectures.push({
      number: n,
      title: s.name.replace(/\s+/gu, " ").trim(),
      minutes: Math.round(s.completion_time * 60),
      freePreview: s.is_preview,
    });
  }
  return {
    channelId: channel.id,
    name: channel.name.trim(),
    url: channel.website_url,
    variantId: channel.product_id ? channel.product_id[0] : null,
    totalLectures: n,
    totalHours: Math.round(channel.total_time * 10) / 10,
    summary:
      typeof channel.description_short === "string"
        ? channel.description_short
            .replace(/<[^>]+>/gu, " ")
            .replace(/\s+/gu, " ")
            .trim()
        : "",
    sections: sections.filter((s) => s.lectures.length > 0),
  };
}

/** The lectures part of a course document. */
export function lecturesMarkdown(course: Course): string {
  return [
    "## محتوى الدورة (المحاضرات)",
    `- المنصة: ${course.url}`,
    `- عدد المحاضرات: ${course.totalLectures} · المدة الكلية: ${course.totalHours} ساعة`,
    ...course.sections.flatMap((s) => [
      ...(s.title ? [`### ${s.title}`] : []),
      ...s.lectures.map(
        (l) =>
          `- المحاضرة ${l.number}: ${l.title}${l.minutes > 0 ? ` (${l.minutes} دقيقة)` : ""}${l.freePreview ? " — متاحة للمشاهدة مجاناً" : ""}`,
      ),
    ]),
  ].join("\n");
}

export async function fetchCourses(odoo: Odoo): Promise<Course[]> {
  const ar = { context: { lang: "ar_001" } };
  const channels = await odoo.call<RawChannel[]>("slide.channel", "search_read", [[["website_published", "=", true]]], {
    fields: ["name", "product_id", "website_url", "total_slides", "total_time", "description_short"],
    ...ar,
  });
  const slides = await odoo.call<RawSlide[]>(
    "slide.slide",
    "search_read",
    [
      [
        ["channel_id", "in", channels.map((c) => c.id)],
        ["website_published", "=", true],
      ],
    ],
    { fields: ["channel_id", "name", "sequence", "is_category", "completion_time", "is_preview"], ...ar },
  );
  return channels.map((c) =>
    buildCourse(
      c,
      slides.filter((s) => s.channel_id && s.channel_id[0] === c.id),
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const courses = await fetchCourses(await connectOdoo(odooConfigFromEnv()));
  const out = fileURLToPath(new URL("../../../docs/pilot/engosoft/private/lectures.json", import.meta.url));
  writeFileSync(out, `${JSON.stringify(courses, null, 2)}\n`);
  console.log(
    `${courses.length} eLearning courses, ${courses.reduce((n, c) => n + c.totalLectures, 0)} lectures, ${courses.filter((c) => c.variantId).length} linked to a website course → ${out}`,
  );
}
