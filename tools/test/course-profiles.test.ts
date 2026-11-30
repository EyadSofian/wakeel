import { describe, expect, test } from "vitest";
import type { CatalogEntry } from "../pilot/engosoft/catalog";
import {
  catalogueSection,
  catalogueTracks,
  courseAliases,
  courseProfile,
  courseSummary,
  lectureOutline,
  PROFILE_MAX_BYTES,
  professionalTracks,
  SUMMARY_MAX_CHARS,
  tracksOf,
} from "../pilot/engosoft/course-profiles";

/** Synthetic pages and catalogue entries in the shape the pilot scripts produce; no customer data. */
const page = (extra = "") => `# دورة تجريبية للأنظمة
- الاسم بالإنجليزية: Sample Systems Course
- كود الدورة: 900
- السعر: لا يُذكر هنا. السعر الوحيد المعتمد يأتي من أداة الأسعار.

## نبذة
دورة عملية في تصميم الأنظمة.

## مميزات الدراسة المسجلة
- تبدأ فوراً

## ماذا ستتعلم
- تصميم نظام كامل.

## المحاضرون
### م.سامي التجريبي
خبرة 10 سنوات في التصميم.

## محتوى الدورة (المحاضرات)
### الوحدة الأولى
- المحاضرة 1: مقدمة (5 دقيقة)
- المحاضرة 2: الأساسيات (9 دقيقة)
### الوحدة الثانية
- المحاضرة 3: التطبيق (12 دقيقة)
### ملفات التطبيق العملي
- المحاضرة 4: ملف (1 دقيقة)
${extra}`;

const entry = (code: string, categories: string[], groups: string[] = [], nameEn = ""): CatalogEntry =>
  ({
    code,
    odooId: Number(code),
    kind: "course",
    nameAr: `دورة ${code}`,
    nameEn,
    categories,
    groups,
    subtitle: "",
    duration: "",
    language: "",
    instructors: ["م.سامي التجريبي"],
    url: `https://example.test/shop/c-${code}`,
    offerings: [{ mode: "recorded", label: "مسجّل", prices: {}, cohorts: [] }],
    review: undefined,
  }) as unknown as CatalogEntry;

describe("course profile", () => {
  test("keeps the facts and useful sections, drops prices and generic marketing", () => {
    const profile = courseProfile(page());
    expect(profile).toContain("- الاسم بالإنجليزية: Sample Systems Course");
    expect(profile).not.toContain("السعر");
    expect(profile).not.toContain("مميزات الدراسة المسجلة");
    expect(profile).toContain("## المحاضرون\n### م.سامي التجريبي");
    // Useful sections come first: about, then what he will learn, then instructors.
    expect(profile.indexOf("## نبذة")).toBeLessThan(profile.indexOf("## ماذا ستتعلم"));
  });

  test("the lecture list becomes an outline with counts; practice files are not a unit", () => {
    expect(courseProfile(page())).toContain(
      "عدد المحاضرات: 4\n- الوحدة الأولى (2 محاضرة)\n- الوحدة الثانية (1 محاضرة)",
    );
    expect(lectureOutline("- Lecture 1: Intro\n- Lecture 2: Basics")).toBe("عدد المحاضرات: 2");
  });

  test("a long page stays under the row budget and ends on a whole sentence", () => {
    const long = `## الوظائف التي تؤهلك لها\n${"مهندس تصميم أنظمة في مشاريع كبيرة. ".repeat(900)}`;
    const profile = courseProfile(page(long));
    expect(Buffer.byteLength(profile)).toBeLessThanOrEqual(PROFILE_MAX_BYTES);
    expect(profile).toContain("## نبذة");
    expect(profile.endsWith("…")).toBe(true);
  });
});

describe("course summary", () => {
  test("facts, about, three outcomes, audience, instructors and lecture count, under the cap", () => {
    const summary = courseSummary(courseProfile(page()));
    expect(summary).toContain("نبذة: دورة عملية في تصميم الأنظمة.");
    expect(summary).toContain("ستتعلم: تصميم نظام كامل.");
    expect(summary).toContain("المحاضرون: م.سامي التجريبي");
    expect(summary).toContain("عدد المحاضرات: 4");
    expect(summary).not.toContain("السعر");
  });

  test("five summaries fit one 12,000-character run result", () => {
    const long = `## نبذة\n${"دورة طويلة جدًا في التصميم. ".repeat(400)}\n\n## ماذا ستتعلم\n${"- مهارة مهمة جدًا في العمل.\n".repeat(40)}`;
    const summary = courseSummary(courseProfile(page(long)));
    expect(summary.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS + 2);
    expect(5 * summary.length).toBeLessThan(12_000);
  });
});

describe("aliases", () => {
  test("Arabic spellings of product names and bracketed acronyms", () => {
    const aliases = courseAliases({ nameAr: "برنامج تخطيط المشاريع ( Primavera P6 )", nameEn: "Primavera P6" });
    expect(aliases).toContain("بريمافيرا");
    expect(aliases).toContain("primavera p6");
    expect(courseAliases({ nameAr: "دورة بدون اسم منتج", nameEn: "" })).toBe("");
  });
});

describe("tracks", () => {
  const entries = [
    entry("20", ["كهرباء"], ["حزم دورات الكهرباء"], "Lighting"),
    entry("23", ["الأكثر مبيعاً", "كهرباء"], ["حزم دورات الكهرباء"], "Light Current"),
    entry("49", ["ميكانيكا"]),
  ];

  test("a course is a member of every website track it is listed under", () => {
    const tracks = catalogueTracks(entries);
    const electrical = tracks.find((t) => t.name === "مسار كهرباء");
    expect(electrical?.codes).toBe("20، 23");
    expect(electrical?.aliases).toContain("electrical");
    expect(electrical?.courses).toContain("دورة 23 (Light Current) — كود 23");
    expect(tracks.find((t) => t.name === "حزم دورات الكهرباء")?.kind).toBe("package");
    expect(tracksOf("23", tracks)).toBe("مسار كهرباء، حزم دورات الكهرباء، مسار الأكثر مبيعاً");
  });

  test("professional tracks keep their levels and codes; a section without codes is not a track", () => {
    const doc = `# Tracks

## المسار الاحترافي للتصميم التجريبي
رابط المسار: https://example.test/track-1
مدة المسار: 10 ساعات
محاضرو المسار: م.سامي التجريبي
المسار مناسب لـ: المهندسين
هتقدر بعد المسار: تصميم نظام
المستوى الاول: دورة أ (كود الدورة 20)؛ دورة ب (كود الدورة 23)
المستوى الثانى: دورة ج (كود الدورة 49)
عن المسار: مسار تجريبي.

## الحزم (مجموعات كورسات على الموقع)
نص بلا أكواد.
`;
    const [track, ...rest] = professionalTracks(doc);
    expect(rest).toEqual([]);
    expect(track).toMatchObject({
      name: "المسار الاحترافي للتصميم التجريبي",
      kind: "professional_track",
      url: "https://example.test/track-1",
      codes: "20، 23، 49",
      audience: "المهندسين",
      instructors: "م.سامي التجريبي",
    });
    expect(track?.courses).toBe(
      "- المستوى الاول: دورة أ (كود الدورة 20)\n- المستوى الاول: دورة ب (كود الدورة 23)\n- المستوى الثانى: دورة ج (كود الدورة 49)",
    );
    expect(track?.aliases).toContain("مسار التصميم التجريبي");
  });

  test("the catalogue section lists a course under each of its tracks, with exact track names", () => {
    const tracks = catalogueTracks(entries);
    const section = catalogueSection(entries, tracks);
    expect(section).toContain("مسار كهرباء: 20 دورة 20؛ 23 دورة 23");
    // Named once, then by code: the instructions have a size limit.
    expect(section).toContain("مسار الأكثر مبيعاً: 23\n");
    expect(section).toContain("- حزم دورات الكهرباء: 20، 23");
  });
});
