/**
 * Course profiles and tracks as table rows, so the customer agent answers "tell me about X" and "which
 * courses are in track Y" from one table lookup instead of several knowledge-base searches (ADR-075).
 *
 *   pnpm tsx tools/pilot/engosoft/course-profiles.ts
 *     reads docs/pilot/engosoft/private/{catalog.json,kb/<code>.md,tracks-odoo.md}
 *     → docs/pilot/engosoft/private/profiles.json
 *
 * Profiles leave prices out: the only prices are the catalogue's, shown by the price cards.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CatalogEntry } from "./catalog";

/** A row holds 16 KB; the profile gets most of it, the rest of the row stays under 4 KB. */
export const PROFILE_MAX_BYTES = 10_000;

/** Sections of a course page, most useful first. Lower ones are cut first when a profile is too long. */
const SECTION_ORDER = [
  "نبذة",
  "ماذا ستتعلم",
  "لمن هذه الدورة",
  "المتطلبات",
  "المحاضرون",
  "طرق الدراسة",
  "الشهادة",
  "دورات المسار",
  "الدورات في الباقة",
  "محتوى الدورة (المحاضرات)",
  "الوظائف التي تؤهلك لها",
];
/** Generic marketing text, the same on every page: it adds bytes, not answers. */
const DROPPED_SECTIONS = new Set(["مميزات الدراسة المسجلة", "مميزات الحضور"]);

const bytes = (s: string) => Buffer.byteLength(s, "utf8");

/** Cuts text at the last sentence or line end that fits, so a profile never ends mid-word. */
function cutTo(text: string, maxBytes: number): string {
  if (bytes(text) <= maxBytes) return text;
  let cut = text;
  while (bytes(cut) > maxBytes) cut = cut.slice(0, Math.floor(cut.length * 0.9));
  const end = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "), cut.lastIndexOf("، "), cut.lastIndexOf("؛ "));
  return `${(end > cut.length / 2 ? cut.slice(0, end + 1) : cut).trimEnd()} …`;
}

/**
 * The lecture list as an outline: each unit's heading and how many lectures it has. The full list stays
 * in the knowledge base for questions about a single lecture.
 */
export function lectureOutline(section: string): string {
  const lines = section.split("\n");
  const units: { title: string; count: number }[] = [];
  let total = 0;
  for (const line of lines) {
    const unit = /^###\s+(.+)$/.exec(line);
    if (unit) {
      units.push({ title: (unit[1] as string).trim(), count: 0 });
      continue;
    }
    if (/^\s*[-*]\s+المحاضرة\s+\d+/u.test(line) || /^\s*[-*]\s+Lecture\s+\d+/iu.test(line)) {
      total++;
      const last = units.at(-1);
      if (last) last.count++;
    }
  }
  const useful = units.filter((u) => u.count > 0 && !/ملفات التطبيق|practice files/iu.test(u.title));
  const head = total ? `عدد المحاضرات: ${total}` : "";
  const body = useful.map((u) => `- ${u.title} (${u.count} محاضرة)`).join("\n");
  return [head, body].filter(Boolean).join("\n");
}

/** A course page (`course-pages.ts` output) as a profile under `maxBytes`, without prices. */
export function courseProfile(markdown: string, maxBytes = PROFILE_MAX_BYTES): string {
  const [preamble = "", ...rest] = markdown.replace(/\r\n?/g, "\n").split(/^## /m);
  const facts = preamble
    .split("\n")
    .filter((l) => l.startsWith("- ") && !l.includes("السعر"))
    .join("\n");
  const sections = new Map<string, string>();
  for (const part of rest) {
    const newline = part.indexOf("\n");
    const title = (newline === -1 ? part : part.slice(0, newline)).trim();
    let body = (newline === -1 ? "" : part.slice(newline + 1)).trim();
    if (DROPPED_SECTIONS.has(title) || body === "") continue;
    if (title.startsWith("محتوى الدورة")) body = lectureOutline(body);
    if (body) sections.set(title, body);
  }
  const ordered = [
    ...SECTION_ORDER.filter((t) => sections.has(t)),
    ...[...sections.keys()].filter((t) => !SECTION_ORDER.includes(t)),
  ];
  const render = (titles: string[], cap?: number) =>
    [facts, ...titles.map((t) => `## ${t}\n${cap ? cutTo(sections.get(t) as string, cap) : sections.get(t)}`)]
      .filter(Boolean)
      .join("\n\n");
  let titles = ordered;
  let text = render(titles);
  // Over the limit: first shorten each section, then drop the least useful ones.
  for (const cap of [2_500, 1_500, 900]) {
    if (bytes(text) <= maxBytes) break;
    text = render(titles, cap);
  }
  while (bytes(text) > maxBytes && titles.length > 1) {
    titles = titles.slice(0, -1);
    text = render(titles, 900);
  }
  return cutTo(text, maxBytes);
}

/** A summary stays small enough for five courses to fit one 12,000-character run result. */
export const SUMMARY_MAX_CHARS = 1_100;

/** The first sentences of a section, up to `max` characters. */
function lead(text: string, max: number): string {
  const flat = clean(text);
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("، "), cut.lastIndexOf("؛ "));
  return `${(end > max / 2 ? cut.slice(0, end + 1) : cut).trim()} …`;
}

/**
 * A short profile for comparing and listing courses: the facts, the first lines of the about section,
 * three outcomes, the audience, the instructors' names and the number of lectures. A comparison of four
 * full profiles (about 30,000 characters) overflowed the run result and the model fetched a course again
 * (production, 2026-12-01).
 */
export function courseSummary(profile: string): string {
  const [facts = "", ...parts] = profile.split(/^## /m);
  const section = (title: string) => {
    const part = parts.find((p) => p.startsWith(title));
    return part ? part.slice(part.indexOf("\n") + 1).trim() : "";
  };
  const items = (text: string, n: number) =>
    text
      .split("\n")
      .filter((l) => l.startsWith("- "))
      .slice(0, n)
      .map((l) => l.slice(2).trim())
      .join("؛ ");
  const keep = facts
    .split("\n")
    .filter((l) => /المدة|مدة|طرق|اللغة|الشهادة/u.test(l))
    .map((l) => l.replace(/^- /, ""))
    .join(" · ");
  const instructors = [...section("المحاضرون").matchAll(/^###\s+(.+)$/gmu)].map((m) => clean(m[1] as string));
  const lectures = /عدد المحاضرات: (\d+)/u.exec(section("محتوى الدورة"))?.[1];
  const lines = [
    keep,
    section("نبذة") && `نبذة: ${lead(section("نبذة"), 320)}`,
    items(section("ماذا ستتعلم"), 3) && `ستتعلم: ${items(section("ماذا ستتعلم"), 3)}`,
    items(section("لمن هذه الدورة"), 2) && `لمن: ${items(section("لمن هذه الدورة"), 2)}`,
    instructors.length ? `المحاضرون: ${instructors.join("، ")}` : "",
    lectures ? `عدد المحاضرات: ${lectures}` : "",
  ].filter(Boolean);
  return lead(lines.join("\n"), SUMMARY_MAX_CHARS).replace(/ (?=نبذة:|ستتعلم:|لمن:|المحاضرون:|عدد المحاضرات:)/gu, "\n");
}

/**
 * Other names customers type for a course: Arabic spellings of product names and the acronyms in
 * brackets. Arabic letter variants are already folded by the table search, so only spellings are listed.
 */
const PRODUCT_SPELLINGS: Record<string, string[]> = {
  revit: ["ريفيت", "ريفت", "ريفيت"],
  primavera: ["بريمافيرا", "بريمافيرا", "بريمافيرة", "بريمفيرا"],
  autocad: ["اوتوكاد", "أوتوكاد", "اتوكاد"],
  etabs: ["ايتابس", "إيتابس"],
  sap: ["ساب"],
  safe: ["سيف"],
  navisworks: ["نافيس ورك", "نافيسورك"],
  lumion: ["لوميون"],
  "3ds max": ["ثري دي ماكس", "3d max", "ثري دي"],
  sketchup: ["سكتش اب", "سكيتش اب", "اسكتش اب"],
  photoshop: ["فوتوشوب"],
  hvac: ["تكييف", "اتش فاك"],
  plc: ["بي ال سي"],
  bms: ["بي ام اس"],
  pmp: ["بي ام بي"],
  bim: ["بيم", "البيم"],
  mep: ["ام اي بي", "الكتروميكانيك"],
  cfm: ["سي اف ام"],
  cmrp: ["سي ام ار بي"],
  tekla: ["تكلا"],
  robot: ["روبوت"],
  civil3d: ["سيفيل ثري دي", "civil 3d"],
  "civil 3d": ["سيفيل ثري دي"],
  excel: ["اكسل", "إكسل"],
  "power bi": ["باور بي اي"],
};

export function courseAliases(entry: Pick<CatalogEntry, "nameAr" | "nameEn">): string {
  const names = `${entry.nameAr} ${entry.nameEn}`.toLowerCase();
  const found = new Set<string>();
  for (const [product, spellings] of Object.entries(PRODUCT_SPELLINGS)) {
    if (names.includes(product)) for (const s of spellings) found.add(s);
  }
  for (const m of names.matchAll(/\(([^)]+)\)/g)) found.add((m[1] as string).trim());
  return [...found].join("، ");
}

export interface TrackRow {
  name: string;
  kind: "professional_track" | "website_track" | "package";
  aliases: string;
  url: string;
  duration: string;
  instructors: string;
  /** One line per course: level, code and name, in the track's order. */
  courses: string;
  codes: string;
  audience: string;
  outcomes: string;
  about: string;
}

/** English and short names for the website's track categories, so "مسار الكهرباء" or "electrical" finds them. */
const TRACK_ALIASES: Record<string, string> = {
  كهرباء: "الكهرباء، كهربا، electrical، electric، التصميمات الكهربائية",
  ميكانيكا: "الميكانيكا، ميكانيك، mechanical، mep، تكييف",
  "دورات الـ BIM": "بيم، البيم، bim",
  "المدني والانشائي": "مدني، انشائي، الإنشائي، civil، structural",
  "الادارة والسلامة": "الإدارة، السلامة، management، safety، ادارة المشاريع",
  "التصميم الداخلي و الديكور": "التصميم الداخلي، ديكور، interior design",
  "الأكثر مبيعاً": "الأكثر مبيعا، best sellers، الأشهر",
  "أنظمة ميكانيكا و كهرباء السيارات": "سيارات، automotive",
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const codesIn = (text: string) => [...text.matchAll(/كود الدورة\s*(\d+)/gu)].map((m) => m[1] as string);

/** The professional tracks document from Odoo (`## <name>` sections with "key: value" lines). */
export function professionalTracks(markdown: string): TrackRow[] {
  const rows: TrackRow[] = [];
  for (const part of markdown.replace(/\r\n?/g, "\n").split(/^## /m).slice(1)) {
    const [titleLine = "", ...lines] = part.split("\n");
    const field = (prefix: RegExp) =>
      clean(
        lines
          .find((l) => prefix.test(l))
          ?.replace(prefix, "")
          .replace(/^[:\s]+/, "") ?? "",
      );
    const levels = lines.filter((l) => /^(المستو[يى]|كورسات المسار)/u.test(l));
    const courses = levels
      .map((l) => {
        const at = l.indexOf(":");
        const level = clean(l.slice(0, at));
        const items = l
          .slice(at + 1)
          .split("؛")
          .map(clean)
          .filter(Boolean);
        return items.map((i) => (level === "كورسات المسار" ? `- ${i}` : `- ${level}: ${i}`)).join("\n");
      })
      .join("\n");
    const name = clean(titleLine);
    const subject = clean(
      name
        .replace(/^المسار\s+الاحتراف[يى]\s*/u, "")
        .replace(/^لل(?=\S)/u, "ال")
        .replace(/^ل(?=\S)/u, "")
        .replace(/[-–—]/g, " "),
    );
    rows.push({
      name,
      kind: "professional_track",
      aliases: [subject, `مسار ${subject}`, `${subject} الاحترافي`].join("، "),
      url: field(/^رابط المسار/u),
      duration: field(/^مدة المسار/u),
      instructors: field(/^محاضرو المسار/u),
      courses,
      codes: codesIn(courses).join("، "),
      audience: field(/^المسار مناسب لـ?/u),
      outcomes: field(/^هتقدر بعد المسار/u),
      about: field(/^عن المسار/u),
    });
  }
  // A section without course codes (the document's note on packages) is not a track.
  return rows.filter((r) => r.codes !== "");
}

/** The website's track categories and course packages, built from the catalogue itself. */
export function catalogueTracks(entries: readonly CatalogEntry[]): TrackRow[] {
  const byName = new Map<string, { kind: TrackRow["kind"]; entries: CatalogEntry[] }>();
  for (const e of entries) {
    for (const c of e.categories) {
      const key = clean(c);
      if (!key) continue;
      const slot = byName.get(`مسار ${key}`) ?? { kind: "website_track" as const, entries: [] };
      slot.entries.push(e);
      byName.set(`مسار ${key}`, slot);
    }
    for (const g of e.groups) {
      const key = clean(g);
      if (!key) continue;
      const slot = byName.get(key) ?? { kind: "package" as const, entries: [] };
      slot.entries.push(e);
      byName.set(key, slot);
    }
  }
  return [...byName.entries()].map(([name, { kind, entries: members }]) => ({
    name,
    kind,
    aliases: TRACK_ALIASES[clean(name.replace(/^مسار /, ""))] ?? "",
    url: "",
    duration: "",
    instructors: [...new Set(members.flatMap((m) => m.instructors))].join("، "),
    courses: members.map((m) => `- ${m.nameAr}${m.nameEn ? ` (${m.nameEn})` : ""} — كود ${m.code}`).join("\n"),
    codes: members.map((m) => m.code).join("، "),
    audience: "",
    outcomes: "",
    about: `${name} على موقع إنجوسوفت يضم ${members.length} ${members.length === 1 ? "دورة" : "دورات"}.`,
  }));
}

/** The names of every track and package a course belongs to, for its row. */
export function tracksOf(code: string, tracks: readonly TrackRow[]): string {
  return tracks
    .filter((t) => t.codes.split("، ").includes(code))
    .map((t) => t.name)
    .join("، ");
}

export const TRACKS_TABLE = {
  name: "tracks",
  description: "Engosoft's professional tracks (levels of courses), website track categories and course packages.",
  columns: [
    { name: "name", type: "string", required: true, unique: true, searchable: true },
    {
      name: "kind",
      type: "enum",
      enumValues: ["professional_track", "website_track", "package"],
      required: true,
      description:
        "professional_track: a full path in levels; website_track: a category on the website; package: a bundle",
    },
    { name: "aliases", type: "string", searchable: true, description: "Other names customers use" },
    { name: "url", type: "string" },
    { name: "duration", type: "string" },
    { name: "instructors", type: "string", searchable: true },
    { name: "courses", type: "string", searchable: true, description: "One line per course: level, name and code" },
    { name: "codes", type: "string", searchable: true, description: "Course codes, comma separated" },
    { name: "audience", type: "string" },
    { name: "outcomes", type: "string" },
    { name: "about", type: "string" },
  ],
} as const;

/** Columns added to the `courses` table (`table.ts`). */
export const PROFILE_COLUMNS = [
  {
    name: "profile",
    type: "string",
    description:
      "The course page without prices: about, what you learn, audience, requirements, instructors, certificate, lecture outline",
  },
  {
    name: "summary",
    type: "string",
    description:
      "A short profile for comparing and listing courses: facts, about, three outcomes, audience, instructors",
  },
  { name: "tracks", type: "string", searchable: true, description: "Tracks and packages that include the course" },
  { name: "aliases", type: "string", searchable: true, description: "Other spellings and names customers use" },
] as const;

/**
 * The catalogue section of the customer instructions: every website track with ALL its courses (a course
 * is listed under each track it belongs to; listing it once hid Light Current from "مسار الكهرباء"),
 * then the professional tracks and packages with their codes. Static, so it stays in the cached prefix.
 */
export function catalogueSection(entries: readonly CatalogEntry[], tracks: readonly TrackRow[]): string {
  const byCode = new Map(entries.map((e) => [e.code, e]));
  // A course is named the first time it appears and listed by code after that: the instructions have a
  // 16,000-character limit, and the best-sellers track alone repeats 28 names.
  const named = new Set<string>();
  const course = (code: string) => {
    const e = byCode.get(code);
    if (!e || named.has(code)) return code;
    named.add(code);
    // Formats are in each row's modes; letters here cost 500 characters of a 16,000 limit.
    return `${e.code} ${clean(e.nameAr)}`;
  };
  const listed = new Set<string>();
  const website = tracks
    .filter((t) => t.kind === "website_track")
    .map((t) => {
      const codes = t.codes.split("، ").filter(Boolean);
      for (const c of codes) listed.add(c);
      return `${t.name}: ${codes.map(course).join("؛ ")}`;
    });
  const others = entries.filter((e) => !listed.has(e.code));
  if (others.length) website.push(`أخرى: ${others.map((e) => course(e.code)).join("؛ ")}`);
  const byKind = (kind: TrackRow["kind"]) =>
    tracks
      .filter((t) => t.kind === kind)
      // Pages are in the tracks table; the instructions have a size limit.
      .map((t) => `- ${t.name}: ${t.codes}`)
      .join("\n");
  return [
    "# Catalogue (code and name; formats are in the courses table)",
    "Website tracks (a course appears under every track it belongs to; named once, then by code):",
    website.join("\n"),
    "",
    "Professional tracks (levels of courses, in order):",
    byKind("professional_track"),
    "",
    "Packages (حزم):",
    byKind("package"),
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const priv = new URL("../../../docs/pilot/engosoft/private/", import.meta.url);
  const read = (name: string) => readFileSync(new URL(name, priv), "utf8");
  const entries = (JSON.parse(read("catalog.json")) as { entries: CatalogEntry[] }).entries;
  const tracks = [
    ...professionalTracks(existsSync(new URL("tracks-odoo.md", priv)) ? read("tracks-odoo.md") : ""),
    ...catalogueTracks(entries),
  ];
  const kbDir = new URL("kb/", priv);
  const pages = new Set(readdirSync(kbDir));
  const courses = entries.map((e) => ({
    code: e.code,
    profile: pages.has(`${e.code}.md`) ? courseProfile(readFileSync(new URL(`${e.code}.md`, kbDir), "utf8")) : "",
    tracks: tracksOf(e.code, tracks),
    summary: "",
    aliases: courseAliases(e),
  }));
  for (const c of courses) c.summary = courseSummary(c.profile);
  writeFileSync(new URL("profiles.json", priv), `${JSON.stringify({ courses, tracks }, null, 1)}\n`);
  writeFileSync(new URL("catalogue-section.md", priv), `${catalogueSection(entries, tracks)}\n`);
  const missing = courses.filter((c) => !c.profile).map((c) => c.code);
  console.log(
    `${courses.length} courses (${missing.length} without a page: ${missing.join(", ") || "none"}), ${tracks.length} tracks`,
  );
}
