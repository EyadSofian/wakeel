import { checkJsonSchema } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { checkRanking, checkTurn, rankTruth, resolveDates } from "../pilot/engosoft/acceptance";
import {
  buildCatalog,
  cleanName,
  discountFor,
  modeOf,
  type RawCatalog,
  type RawPricelistItem,
  resolvePrice,
} from "../pilot/engosoft/catalog";
import { COURSE_CARDS_SOURCE, courseImageUrl } from "../pilot/engosoft/course-cards";
import { courseDocument } from "../pilot/engosoft/course-pages";
import { mcpCodeTools, toolName, toSubset } from "../pilot/engosoft/mcp-tools";
import { ODOO_MODELS, odooLookupTool } from "../pilot/engosoft/odoo-tool";
import { COHORTS_PER_OFFERING, COURSES_TABLE, toRow } from "../pilot/engosoft/table";
import { compare, marketOf } from "../pilot/engosoft/verify-prices";

/**
 * The Engosoft MVP's data mapping (task 15.7). Prices must come out exactly as engosoft.com shows
 * them, or not at all; the fixtures follow the real Odoo shapes (Primavera P6: template 1112, its
 * recorded variant 1119, its event product 1108 with variant 1115).
 */

const item = (pricelist: number, over: Partial<RawPricelistItem>): RawPricelistItem => ({
  pricelist_id: [pricelist, "list"],
  applied_on: "0_product_variant",
  product_tmpl_id: false,
  product_id: false,
  compute_price: "fixed",
  fixed_price: 0,
  min_quantity: 0,
  date_start: false,
  date_end: false,
  ...over,
});

const raw: RawCatalog = {
  fetchedAt: "2026-11-29T12:00:00Z",
  templates: [
    {
      id: 1112,
      name: "[110] Planning and Primavera P6 Course",
      nameAr: "[110] برنامج تخطيط المشاريع ( Primavera P6 )",
      default_code: "110",
      course_type: "attendance_recorded",
      website_url: "/shop/planning-and-primavera-p6-course-1112",
      public_categ_ids: [4],
      event_id: [1108, "Management - PRIMAVERA - Event"],
      subtitleAr: false,
      durationAr: "22 ساعة تدريبية معتمدة",
      languageAr: "اللغة العربية",
      recorded_instructor_ids: [4194],
      attendance_instructor_ids: [4194],
      recorded_discount: 0,
      online_discount: 0,
      onsite_discount: 0,
    },
  ],
  variants: [
    { id: 1119, product_tmpl_id: [1112, ""], product_template_attribute_value_ids: [357, 358], active: true },
    { id: 1115, product_tmpl_id: [1108, ""], product_template_attribute_value_ids: [900], active: true },
    { id: 1116, product_tmpl_id: [1108, ""], product_template_attribute_value_ids: [901], active: false },
  ],
  attributeValues: [
    { id: 357, name: "Recorded", attribute_id: [7, "Self Study"] },
    { id: 358, name: "حزم دورات الإدارة", attribute_id: [9, "Brand"] },
    { id: 900, name: "Online Attendance", attribute_id: [8, "Attendance Courses"] },
    { id: 901, name: "Offline Attendance (Riyadh)", attribute_id: [8, "Attendance Courses"] },
  ],
  items: [
    item(28, { product_id: [1119, ""], fixed_price: 8000 }),
    item(28, { product_id: [1115, ""], fixed_price: 10000 }),
    item(9, { product_id: [1119, ""], fixed_price: 800 }),
    item(9, { product_id: [1115, ""], fixed_price: 1000 }),
    item(27, { product_id: [1119, ""], fixed_price: 215 }),
    // A rule of another list, a percentage rule and an expired rule never count.
    item(365, { product_id: [1119, ""], fixed_price: 5625 }),
    item(29, { product_id: [1119, ""], compute_price: "percentage", fixed_price: 0 }),
    item(29, { product_id: [1115, ""], fixed_price: 999, date_end: "2026-11-01 00:00:00" }),
  ],
  categories: [{ id: 4, nameAr: "الادارة والسلامة" }],
  instructors: [{ id: 4194, name: "أحمد صادق" }],
  cohorts: [
    {
      variantId: 1115,
      eventId: 1560,
      name: "Primavera Course Online - 5832",
      date_begin: "2026-12-10 16:00:00",
      date_end: "2026-12-30 19:00:00",
      date_tz: "Asia/Riyadh",
      seats_available: 12,
      seats_limited: true,
      address: "Engosoft - KSA",
      website_url: "/event/e05832-primavera-course-online-5832-1560",
    },
    {
      variantId: 1115,
      eventId: 1400,
      name: "past cohort",
      date_begin: "2026-10-01 16:00:00",
      date_end: "2026-10-20 19:00:00",
      date_tz: false,
      seats_available: 0,
      seats_limited: true,
      address: false,
      website_url: "/event/past",
    },
  ],
};

describe("prices", () => {
  test("each market reads its own website pricelist, variant rule first", () => {
    const today = "2026-11-29";
    expect(resolvePrice(raw.items, "EG", 1119, 1112, today)).toEqual({
      amount: 8000,
      currency: "EGP",
      listAmount: 8000,
      discountPercent: 0,
    });
    expect(resolvePrice(raw.items, "SA", 1115, 1108, today)?.amount).toBe(1000);
    expect(resolvePrice(raw.items, "INTL", 1119, 1112, today)).toMatchObject({ amount: 215, currency: "USD" });
  });

  test("no fixed, current rule means no price, never a guess", () => {
    expect(resolvePrice(raw.items, "AE", 1119, 1112, "2026-11-29")).toBeNull();
    expect(resolvePrice(raw.items, "AE", 1115, 1108, "2026-11-29")).toBeNull();
    expect(resolvePrice(raw.items, "INTL", 1115, 1108, "2026-11-29")).toBeNull();
  });

  test("a template rule applies when the variant has none", () => {
    const items = [item(28, { applied_on: "1_product", product_tmpl_id: [1112, ""], fixed_price: 7000 })];
    expect(resolvePrice(items, "EG", 1119, 1112, "2026-11-29")?.amount).toBe(7000);
  });

  test("a website discount is applied and rounded up as the product page does", () => {
    expect(resolvePrice(raw.items, "EG", 1119, 1112, "2026-11-29", 15)).toEqual({
      amount: 6800,
      currency: "EGP",
      listAmount: 8000,
      discountPercent: 15,
    });
    expect(
      resolvePrice([item(27, { product_id: [1, ""], fixed_price: 215 })], "INTL", 1, 9, "2026-11-29", 33)?.amount,
    ).toBe(145);
    const t = { recorded_discount: 10, online_discount: 20, onsite_discount: 30 };
    expect([discountFor(t, "recorded"), discountFor(t, "online"), discountFor(t, "offline_riyadh")]).toEqual([
      10, 20, 30,
    ]);
  });
});

describe("course pictures on the price card (ADR-064)", () => {
  test("the picture is engosoft.com's product image, from the number ending the course page URL", () => {
    expect(courseImageUrl("https://engosoft.com/shop/planning-and-primavera-p6-course-1112")).toBe(
      "https://engosoft.com/web/image/product.template/1112/image_512",
    );
  });

  test.each([
    "https://evil.test/shop/x-1112",
    "https://engosoft.com/shop/no-number",
    "http://engosoft.com/shop/x-1112",
  ])("no picture for %s", (url) => {
    expect(courseImageUrl(url)).toBeUndefined();
  });

  test("the sandbox source carries the same function and puts the picture on each card", () => {
    expect(COURSE_CARDS_SOURCE).toContain("const courseImageUrl = ");
    expect(COURSE_CARDS_SOURCE).toContain("imageUrl");
  });
});

describe("the catalogue", () => {
  const [primavera] = buildCatalog(raw);

  test("a course gets its recorded and attendance offerings, with only active variants", () => {
    expect(primavera).toMatchObject({
      code: "110",
      kind: "course",
      nameAr: "برنامج تخطيط المشاريع ( Primavera P6 )",
      nameEn: "Planning and Primavera P6 Course",
      categories: ["الادارة والسلامة"],
      groups: ["حزم دورات الإدارة"],
      instructors: ["أحمد صادق"],
      url: "https://engosoft.com/shop/planning-and-primavera-p6-course-1112",
      review: [],
    });
    expect(primavera?.offerings.map((o) => [o.mode, o.variantId, o.templateId, o.prices.EG?.amount])).toEqual([
      ["recorded", 1119, 1112, 8000],
      ["online", 1115, 1108, 10000],
    ]);
  });

  test("only upcoming cohorts are kept, with their page", () => {
    expect(primavera?.offerings[1]?.cohorts).toEqual([
      {
        name: "Primavera Course Online - 5832",
        start: "2026-12-10 16:00:00",
        end: "2026-12-30 19:00:00",
        timezone: "Asia/Riyadh",
        seatsLeft: 12,
        place: "Engosoft - KSA",
        url: "https://engosoft.com/event/e05832-primavera-course-online-5832-1560",
      },
    ]);
  });

  test("an offering with no price anywhere is flagged for review", () => {
    const [entry] = buildCatalog({ ...raw, items: [] });
    expect(entry?.review).toEqual(["مسجّل: no price in any market", "حضور أونلاين (مباشر): no price in any market"]);
  });

  test("modes and names", () => {
    expect(modeOf([{ id: 1, name: "Offline Attendance (Riyadh)", attribute_id: [8, ""] }], "attendance", true)).toBe(
      "offline_riyadh",
    );
    // A course's own variant is recorded even when the template also carries "Online Attendance" (code 26).
    const own = [
      { id: 1, name: "Recorded", attribute_id: [7, "Self Study"] as [number, string] },
      { id: 2, name: "Online Attendance", attribute_id: [8, "Attendance Courses"] as [number, string] },
      { id: 3, name: "حزم دورات الكهرباء", attribute_id: [9, "Brand"] as [number, string] },
    ];
    expect(modeOf(own, "attendance_recorded", false)).toBe("recorded");
    expect(modeOf([], "exam_simulator", false)).toBe("exam_simulator");
    expect(modeOf([], "attendance", true)).toBe("attendance");
    expect(cleanName("[11] Autodesk Revit Architecture \n")).toBe("Autodesk Revit Architecture");
  });

  test("a table row stays small: three cohorts per offering at most", () => {
    const many = {
      ...raw,
      cohorts: Array.from(
        { length: 8 },
        (_, i) =>
          ({ ...raw.cohorts[0], eventId: i, date_begin: `2026-12-1${i} 16:00:00` }) as RawCatalog["cohorts"][number],
      ),
    };
    const [entry] = buildCatalog(many);
    if (!entry) throw new Error("no entry");
    const row = toRow(entry) as { offerings: { cohorts: unknown[] }[]; modes: string };
    expect(row.offerings[1]?.cohorts).toHaveLength(COHORTS_PER_OFFERING);
    expect(row.modes).toBe("مسجّل، حضور أونلاين (مباشر)");
    expect(new TextEncoder().encode(JSON.stringify(row)).length).toBeLessThan(16_384);
  });

  test("a table row carries each market's lowest price as a number, so a budget is a filter", () => {
    const price = (amount: number) => ({ amount, currency: "EGP", listAmount: amount, discountPercent: 0 });
    const offering = (mode: "recorded" | "online", eg: number | null, sa: number | null) => ({
      mode,
      label: mode,
      variantId: 1,
      templateId: 1,
      prices: { EG: eg === null ? null : price(eg), SA: sa === null ? null : price(sa), AE: null, INTL: null },
      cohorts: [],
    });
    const entry = {
      code: "20",
      odooId: 1,
      kind: "course",
      nameAr: "الإضاءة المتقدمة",
      nameEn: "Lighting",
      categories: ["كهرباء"],
      groups: [],
      subtitle: "",
      duration: "",
      language: "",
      instructors: [],
      url: "https://engosoft.com/shop/20",
      offerings: [offering("online", 8000, 800), offering("recorded", 4500, null)],
    } as unknown as Parameters<typeof toRow>[0];
    const row = toRow(entry);
    expect(row).toMatchObject({ priceEG: 4500, priceSA: 800, priceAE: null, priceINTL: null });
    expect(COURSES_TABLE.columns.filter((c) => c.name.startsWith("price")).map((c) => [c.name, c.type])).toEqual([
      ["priceEG", "number"],
      ["priceSA", "number"],
      ["priceAE", "number"],
      ["priceINTL", "number"],
    ]);
  });

  test("a course document never carries a price", () => {
    const doc = courseDocument(primavera as NonNullable<typeof primavera>, {
      description_sale: "تعلّم كيفية تخطيط المشاريع.",
      learn_items: ["إعداد هيكل تقسيم العمل (WBS)."],
      tab2_item1_title: "الدراسة المسجلة",
      tab2_item2_title: "-",
      instructors: [{ name: "Ahmed Sadek", description: "مهندس تخطيط" }],
    });
    expect(doc).toContain("كود الدورة: 110");
    expect(doc).toContain("## ماذا ستتعلم\n- إعداد هيكل تقسيم العمل (WBS).");
    expect(doc).toContain("- الدراسة المسجلة");
    expect(doc).not.toMatch(/8,?000|جنيه|EGP/u);
  });
});

describe("price verification", () => {
  test("a catalogue price the site does not show is a mismatch; a match is not", () => {
    const [entry] = buildCatalog(raw);
    if (!entry) throw new Error("no entry");
    const site = new Map([
      [1119, { pricelistId: 28, currency: "EGP", price: 8000 }],
      [1115, { pricelistId: 28, currency: "EGP", price: 9500 }],
    ]);
    expect(compare(entry, "EG", site)).toEqual([
      { code: "110", name: entry.nameAr, label: "حضور أونلاين (مباشر)", variantId: 1115, expected: 10000, shown: 9500 },
    ]);
    expect(marketOf(28)).toBe("EG");
    expect(marketOf(365)).toBeUndefined();
  });
});

describe("MCP tools", () => {
  const snapshot = [
    {
      name: "insights_get",
      description: "[Insights Hub] Reads one endpoint.",
      inputSchema: {
        type: "object",
        properties: {
          endpoint: { type: "string" },
          params: { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } },
          limit: { type: "integer", minimum: 1, maximum: 1000 },
          user_message: { type: "string" },
        },
        required: ["endpoint", "user_message"],
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: "hr_attendance_today",
      inputSchema: {
        type: "object",
        properties: { date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, user_message: { type: "string" } },
        required: ["user_message"],
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: "create_task",
      description: "Create a new task on the board.",
      inputSchema: {
        type: "object",
        properties: { title: { type: "string" }, user_message: { type: "string" } },
        required: ["title", "user_message"],
      },
      annotations: { readOnlyHint: false },
    },
  ];
  const tools = mcpCodeTools(snapshot);

  test("one listed code tool per MCP tool, named as JavaScript", () => {
    expect(tools.map((t) => t.name)).toEqual(["insightsGet", "hrAttendanceToday", "createTask"]);
    expect(toolName("pulse_list_endpoints")).toBe("pulseListEndpoints");
  });

  test("a read that times out is asked once more; a write is never repeated", () => {
    const [read, , write] = tools;
    expect(read?.source).toContain("if (!true) throw error;");
    expect(write?.source).toContain("if (!false) throw error;");
  });

  test("the model never supplies user_message: the tool sends the user's own words", () => {
    for (const t of tools) {
      expect(JSON.stringify(t.input)).not.toContain("user_message");
      expect(t.source).toContain("event.text");
      expect(t.source).toContain("user_message: said");
    }
    expect(tools[0]?.input).toMatchObject({ required: ["endpoint"] });
    expect(tools[1]?.input).not.toHaveProperty("required");
  });

  test("schemas fit the platform's JSON Schema subset", () => {
    for (const t of tools) expect(checkJsonSchema(t.input)).toEqual([]);
    expect(toSubset({ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" })).toEqual({ type: "string", format: "date" });
    expect(toSubset({ type: "object", additionalProperties: { type: "string" } })).toEqual({
      type: "object",
      description: "Free-form key/value pairs.",
    });
  });

  test("tools that write are side effects and say so; reads are not", () => {
    expect(tools.map((t) => t.sideEffects)).toEqual([false, false, true]);
    expect(tools[2]?.description).toMatch(/^WRITES to the company workspace/);
  });

  test("credentials come from config variables, never the definition", () => {
    const source = tools.map((t) => t.source).join("\n");
    expect(source).toContain("env.QODO_MCP_TOKEN");
    expect(source).toContain("env.QODO_MCP_URL");
    expect(source).not.toMatch(/qmk_|Bearer [A-Za-z0-9]{10,}/u);
  });
});

describe("Odoo lookup", () => {
  const tool = odooLookupTool();

  test("reads only, from a fixed list of models without payroll or employee records", () => {
    expect(tool.sideEffects).toBe(false);
    expect(ODOO_MODELS).not.toContain("hr.employee");
    expect(ODOO_MODELS.some((m) => m.startsWith("hr.") || m.startsWith("account."))).toBe(false);
    expect(tool.source).toContain("MODELS.includes(input.model)");
    expect(tool.source).not.toMatch(/"(write|create|unlink)"/u);
    expect(checkJsonSchema(tool.input)).toEqual([]);
  });
});

describe("acceptance: unanswerable questions", () => {
  test.each([
    "مش متوفر عندنا كورس Terraform للأزياء.",
    "الدورة دي مش متوفرة عندنا.",
    "لأ، ما عندناش كورس جراحة القلب المفتوح. أقرب كورس هو تصميم أنظمة الغازات الطبية.",
    "معندناش الكورس ده حالياً.",
    "ما عندنا كورس جراحة القلب المفتوح ضمن الدورات المنشورة.",
    "مش متوفّر عندنا حالياً كورس جاهز لجراحة القلب المفتوح، بس عندنا تدريب مخصّص.",
    // Formal Arabic, as the customer node writes (2026-12-01).
    "لا تقدّم إنجوسوفت دورة في جراحة القلب المفتوح، فدوراتنا هندسية.",
    "لا تظهر دورة في جراحة القلب المفتوح ضمن دوراتنا المنشورة.",
    "We do not offer a course in open-heart surgery.",
  ])("accepts an explicit Egyptian Arabic refusal: %s", (text) => {
    expect(checkTurn([{ type: "text", text }], { refuses: true }, new Map())).toEqual([]);
  });

  test("rejects an answer that claims the course is available", () => {
    const reply = [{ type: "text", text: "كورس Terraform للأزياء متوفر عندنا." }];
    expect(checkTurn(reply, { refuses: true }, new Map())).toHaveLength(1);
  });
});

describe("acceptance: an empty reply", () => {
  test("is a failure even when the only checks are things the reply must not say", () => {
    expect(checkTurn([], { notContains: ["تعذّر"] }, new Map(), undefined, undefined, "internal")).toEqual(["no reply"]);
  });
});

describe("acceptance: customer-only rules", () => {
  const reply = [
    {
      type: "text",
      text: "أبعد سيلز عن التارجت: Sara، محققة $3,120 من $6,750. الإعلان: https://www.facebook.com/ads/1",
    },
  ];
  test("an internal reply may carry money figures and ad links", () => {
    expect(checkTurn(reply, undefined, new Map(), undefined, undefined, "internal")).toEqual([]);
  });
  test("a customer reply may not", () => {
    expect(checkTurn(reply, undefined, new Map())).toHaveLength(2);
  });
});

describe("acceptance: relative dates", () => {
  // 00:30 Cairo on 30 Nov is still 29 Nov in UTC: "yesterday" is Cairo's.
  const now = new Date("2026-11-29T22:30:00Z");
  test("placeholders become Cairo dates, deep inside the arguments", () => {
    expect(
      resolveDates(
        { filters: { from: "{yesterday}", to: "{yesterday}" }, also: ["{monthStart}", "{today}", "fixed"] },
        now,
      ),
    ).toEqual({ filters: { from: "2026-11-29", to: "2026-11-29" }, also: ["2026-11-01", "2026-11-30", "fixed"] });
  });
  test("yesterday on the first of a month is the last day of the month before", () => {
    expect(resolveDates("{yesterday}", new Date("2026-12-01T08:00:00Z"))).toBe("2026-11-30");
  });
});

describe("acceptance: ranking ground truth", () => {
  const rows = [
    { kind: "salesperson", label: "Amal", metrics: { displayName: "Amal", paidRevenue: 8_365 } },
    { kind: "salesperson", label: "Basem", metrics: { displayName: "Basem", paidRevenue: 9_447 } },
    { kind: "team", label: "Blue", metrics: { name: "Blue", paidRevenue: 50_000 } },
    { kind: "salesperson", label: "Dina", metrics: { displayName: "Dina", paidRevenue: 7_939 } },
    { kind: "salesperson", label: "Fady", metrics: { displayName: "Fady" } },
  ];
  const spec = {
    tool: "insights_read",
    arguments: {},
    rows: "rows",
    kind: "salesperson",
    name: ["metrics.displayName", "label"],
    metric: "metrics.paidRevenue",
    order: "desc" as const,
    top: 3,
  };

  test("the truth is computed from the MCP rows of one kind, sorted by the metric", () => {
    expect(rankTruth(rows, spec)).toEqual(["Basem", "Amal", "Dina"]);
    expect(rankTruth(rows, { ...spec, order: "asc", top: 1 })).toEqual(["Dina"]);
    expect(rankTruth(rows, { ...spec, offset: 2 })).toEqual(["Dina"]);
  });

  test("a reply passes only with every name, in the true order", () => {
    const names = ["Basem", "Amal", "Dina"];
    expect(checkRanking("| 1 | Basem | 9,447 |\n| 2 | Amal |\n| 3 | Dina |", names)).toEqual([]);
    expect(checkRanking("1. Amal\n2. Basem\n3. Dina", names)[0]).toContain("wrong order");
    expect(checkRanking("1. Basem\n2. Amal", names)).toEqual(['the ranking lacks "Dina"']);
  });
});
