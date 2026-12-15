/**
 * Majed's course catalogue, read from Engosoft's courses knowledge file (the Botpress KB
 * `EngoSoft_Courses_KB.md`, kept in the git-ignored private folder).
 *
 * The file is a list of `## <name>` records with `**Field:** value` lines, in sections `# Tracks`,
 * `# Packages and courses` (grouping rules), `# Payment (Courses)` / `# Payment (Tracks)` (extra
 * page links) and a last section `# تعديلات` whose records **override** fields of the records above.
 * Botpress indexed the file as is, so a search could return the old field next to its correction;
 * here every correction is applied once, and the result is what the agent, the cleaned knowledge
 * file and the evals all read. One source, so a link the agent sends can be checked against the
 * same data it came from.
 */

export type CourseSection = "course" | "track";

export interface CatalogueEntry {
  /** The record's heading, as written (English). */
  name: string;
  section: CourseSection;
  /** `engosoft_course:…` */
  id?: string;
  category?: string;
  /** Recorded / Online / In-person, as written ("Online & Recorded"). */
  type?: string;
  titleAr?: string;
  instructors?: string;
  description?: string;
  duration?: string;
  audience?: string;
  level?: string;
  keywords?: string;
  /** The only link a visitor is sent to for this record. */
  page?: string;
  promo?: string[];
  reviews?: string[];
  content?: string[];
}

export interface ExtraPage {
  name: string;
  url: string;
  kind: "course" | "track";
}

export interface GroupingRule {
  title: string;
  triggers: string[];
  courses: string[];
}

export interface Catalogue {
  entries: CatalogueEntry[];
  /** Pages listed only under "Payment": real pages with no record of their own. */
  extraPages: ExtraPage[];
  rules: GroupingRule[];
  /** Headings with no fields (left-overs in the file), reported so a person can clean them. */
  emptyHeadings: string[];
}

const FIELD = /^\s*(?:[-*]\s*)?\*\*([^*:]+?)(?::\*\*|\*\*\s*:)\s*(.*)$/u;
const URL = /https?:\/\/[^\s)\]>]+/gu;

function urls(text: string): string[] {
  return [...text.matchAll(URL)].map((m) => m[0].replace(/[.,،]+$/u, ""));
}

function clean(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

type Fields = Map<string, string>;

/** Splits `## name` blocks into fields; continuation lines join the field above. */
function parseBlock(lines: readonly string[]): Fields {
  const fields: Fields = new Map();
  let current: string | undefined;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.trim() === "" || line.trim() === "---") continue;
    const m = FIELD.exec(line);
    if (m) {
      current = clean(m[1] ?? "");
      const value = (m[2] ?? "").trim();
      fields.set(current, fields.has(current) ? `${fields.get(current)} ${value}` : value);
    } else if (current) {
      fields.set(current, `${fields.get(current) ?? ""}\n${line.trim()}`);
    }
  }
  return fields;
}

function entryFrom(name: string, section: CourseSection, f: Fields): CatalogueEntry {
  const get = (key: string) => {
    const v = f.get(key);
    return v === undefined ? undefined : v.trim();
  };
  const linkList = (...keys: string[]) => {
    const out = keys.flatMap((k) => urls(get(k) ?? ""));
    return out.length ? [...new Set(out)] : undefined;
  };
  const e: CatalogueEntry = { name, section };
  const id = get("ID");
  if (id) e.id = id.replace(/`/gu, "");
  const set = <K extends keyof CatalogueEntry>(key: K, value: CatalogueEntry[K] | undefined) => {
    if (value !== undefined && value !== "") e[key] = value;
  };
  set("category", get("Category"));
  set("type", get("Type"));
  set("titleAr", get("Original Title (AR)"));
  set("instructors", get("Instructor(s)"));
  set("description", get("Description") ? clean(get("Description") as string) : undefined);
  set("duration", get("Duration") ?? get("Lectures") ?? get("Lecture"));
  set("audience", get("Target Audience"));
  set("level", get("Experience Level"));
  set("keywords", get("Keyword Tree") ? clean(get("Keyword Tree") as string) : undefined);
  set("page", urls(get("Course Page") ?? "")[0]);
  set("promo", linkList("Course Promo", "Introductory Lecture"));
  set("reviews", linkList("Student Reviews", "Customer Reviews"));
  set("content", linkList("Course Content"));
  return e;
}

/** Applies a `# تعديلات` record: every field it names replaces the same field of the record. */
function amend(target: CatalogueEntry, fix: CatalogueEntry): void {
  for (const [key, value] of Object.entries(fix) as [keyof CatalogueEntry, unknown][]) {
    if (key === "name" || key === "section" || value === undefined) continue;
    (target as unknown as Record<string, unknown>)[key] = value;
  }
}

function parseRules(lines: readonly string[]): GroupingRule[] {
  const rules: GroupingRule[] = [];
  let rule: GroupingRule | undefined;
  for (const line of lines) {
    const head = /^##\s+(.+?)\s*$/u.exec(line);
    if (head) {
      rule = { title: (head[1] ?? "").trim(), triggers: [], courses: [] };
      rules.push(rule);
      continue;
    }
    if (!rule) continue;
    const quoted = [...line.matchAll(/"([^"]+)"/gu)].map((m) => (m[1] ?? "").trim());
    if (/Keyword Tree/u.test(line)) rule.triggers.push(...quoted);
    const item = /^\s*-\s+(.+?)\s*$/u.exec(line);
    if (item) rule.courses.push((item[1] ?? "").trim());
  }
  return rules;
}

function parsePayment(lines: readonly string[], kind: ExtraPage["kind"]): ExtraPage[] {
  const out: ExtraPage[] = [];
  let name = "";
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    const link = urls(t)[0];
    if (link && name) {
      out.push({ name, url: link, kind });
      name = "";
    } else if (!link) {
      name = t.replace(/:\s*$/u, "").trim();
    }
  }
  return out;
}

/** Parses the courses knowledge file into one catalogue with every correction applied. */
export function parseCatalogue(markdown: string): Catalogue {
  const lines = markdown.replace(/\r\n?/gu, "\n").split("\n");
  type Part = { top: string; name?: string; body: string[] };
  const parts: Part[] = [];
  let top = "";
  for (const line of lines) {
    const h1 = /^#\s+(.+?)\s*$/u.exec(line);
    if (h1) {
      top = (h1[1] ?? "").trim();
      parts.push({ top, body: [] });
      continue;
    }
    const h2 = /^##\s+(.+?)\s*$/u.exec(line);
    if (h2) {
      parts.push({ top, name: (h2[1] ?? "").trim(), body: [] });
      continue;
    }
    parts.at(-1)?.body.push(line);
  }

  const entries: CatalogueEntry[] = [];
  const fixes: { name: string; fields: Fields }[] = [];
  const emptyHeadings: string[] = [];
  const ruleLines: string[] = [];
  const extraPages: ExtraPage[] = [];
  for (const part of parts) {
    const topic = part.top.toLowerCase();
    if (topic.startsWith("packages")) {
      if (part.name) ruleLines.push(`## ${part.name}`);
      ruleLines.push(...part.body);
      continue;
    }
    if (topic === "payment (courses)" && !part.name) {
      extraPages.push(...parsePayment(part.body, "course"));
      continue;
    }
    if (topic === "payment (tracks)" && !part.name) {
      extraPages.push(...parsePayment(part.body, "track"));
      continue;
    }
    if (!part.name) continue;
    const fields = parseBlock(part.body);
    if (part.top === "تعديلات") {
      fixes.push({ name: part.name, fields });
      continue;
    }
    if (fields.size === 0) {
      emptyHeadings.push(part.name);
      continue;
    }
    entries.push(entryFrom(part.name, topic === "tracks" ? "track" : "course", fields));
  }

  for (const fix of fixes) {
    const target = entries.find((e) => e.name.toLowerCase() === fix.name.toLowerCase());
    if (target) amend(target, entryFrom(fix.name, target.section, fix.fields));
  }

  const known = new Set(entries.map((e) => e.page).filter(Boolean));
  return {
    entries,
    extraPages: extraPages.filter((p) => !known.has(p.url)),
    rules: parseRules(ruleLines),
    emptyHeadings,
  };
}

/** Every link the agent may send for the catalogue: pages, promo and review videos. */
export function catalogueLinks(c: Catalogue): Set<string> {
  const out = new Set<string>();
  for (const e of c.entries) {
    if (e.page) out.add(e.page);
    for (const u of [...(e.promo ?? []), ...(e.reviews ?? [])]) out.add(u);
  }
  for (const p of c.extraPages) out.add(p.url);
  return out;
}

/** The kind of attendance a record's Type allows, in the words the agent uses. */
export function attendanceModes(type: string | undefined): string[] {
  if (!type) return [];
  const t = type.toLowerCase();
  const modes: string[] = [];
  if (t.includes("recorded")) modes.push("مسجّلة");
  if (t.includes("online")) modes.push("أونلاين");
  if (t.includes("person") || t.includes("حضور")) modes.push("حضوري");
  return modes;
}

/**
 * The catalogue index the agent reads on every turn: one line per record with what it needs to
 * recommend, name an instructor and send the page without a search. Descriptions, outlines and
 * bios stay in the knowledge base. `P`/`R` say the record has a promo video / reviews to offer.
 */
export function renderIndex(c: Catalogue): string {
  const line = (e: CatalogueEntry) => {
    const flags = [e.promo?.length ? "P" : "", e.reviews?.length ? "R" : ""].join("");
    const parts = [
      e.titleAr ? `${e.titleAr} (${e.name})` : e.name,
      attendanceModes(e.type).join("/") || "—",
      e.instructors ? clean(e.instructors) : "—",
      e.page ?? "NO PAGE",
    ];
    if (flags) parts.push(flags);
    return `- ${parts.join(" | ")}`;
  };
  const courses = c.entries.filter((e) => e.section === "course").map(line);
  const tracks = c.entries.filter((e) => e.section === "track").map(line);
  const extra = c.extraPages.map((p) => `- ${p.name} | ${p.url}`);
  const rules = c.rules.map(
    (r) => `- ${r.title.replace(/\s*(GROUPING\s+)?RULE\s*$/iu, "").trim()}: ${r.courses.join(" / ")}`,
  );
  return [
    "Courses (Arabic title (English name) | attendance | instructor | page | P=promo video, R=reviews):",
    ...courses,
    "",
    "Professional tracks (same columns):",
    ...tracks,
    "",
    "More course and track pages (name | page):",
    ...extra,
    "",
    "Package contents (the only source for what a package holds):",
    ...rules,
  ].join("\n");
}

/**
 * The courses file as the knowledge base should hold it: one block per record with corrections
 * applied, no override section, no duplicate fields. Searching it can no longer return a stale link.
 */
export function renderKnowledgeFile(c: Catalogue): string {
  const block = (e: CatalogueEntry) => {
    const rows: [string, string | undefined][] = [
      ["Arabic title", e.titleAr],
      ["Kind", e.section === "track" ? "Professional track" : "Course"],
      ["Category", e.category],
      ["Attendance", e.type],
      ["Instructor(s)", e.instructors],
      ["Duration", e.duration],
      ["Target audience", e.audience],
      ["Experience level", e.level],
      ["Description", e.description],
      ["Search terms", e.keywords],
      ["Course page", e.page],
      ["Promo video", e.promo?.join(" ")],
      ["Trainee reviews", e.reviews?.join(" ")],
      ["Course outline", e.content?.join(" ")],
    ];
    return [`## ${e.name}`, ...rows.filter(([, v]) => v).map(([k, v]) => `**${k}:** ${v}`)].join("\n");
  };
  return ["# Engosoft courses and professional tracks", "", ...c.entries.map(block).flatMap((b) => [b, ""])].join("\n");
}
