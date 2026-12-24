import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { AgentSpec } from "@wakeel/contracts";
import { describe, expect, it } from "vitest";
import { applyOverrides } from "../pilot/engosoft/majed-v2/build";
import {
  attendanceModes,
  catalogueLinks,
  parseCatalogue,
  renderIndex,
  renderKnowledgeFile,
} from "../pilot/engosoft/majed-v2/catalogue";
import {
  alwaysChecks,
  arabicShare,
  buttonsIn,
  checkButtons,
  checkForbidden,
  checkLinks,
  checkMsa,
  checkNoCompetitor,
  checkNoPrice,
  linksIn,
} from "../pilot/engosoft/majed-v2/checks";
import { CASES, caseMetadata, TRAINEE, traineeAttributes } from "../pilot/engosoft/majed-v2/evals/cases";
import {
  baselineEstimate,
  checkTurn,
  localTarget,
  percentile,
  turnContext,
} from "../pilot/engosoft/majed-v2/evals/run";
import {
  buildMajedSpec,
  CAIRO_NOW_SOURCE,
  cairoNow,
  chatModel,
  MAJED_MODEL,
  majedTools,
} from "../pilot/engosoft/majed-v2/spec";

const WEBHOOKS = {
  saveNotes: "https://n8n.example.com/webhook/notes",
  calendar: "https://n8n.example.com/webhook/calendar",
  quizEmail: "https://n8n.example.com/webhook/quiz",
};

// A made-up catalogue in the courses file's format: records, a track, grouping rules, payment
// pages, and an override section that corrects an earlier record.
const FIXTURE = `# Courses

## Pump Basics
**ID:** \`engosoft_course:pumps\`
**Category:** Mechanical
**Type:** Online & Recorded
**Description:** Pumps from zero.
Second line of the description.
**Original Title (AR):** أساسيات المضخات
**Instructor(s):** Eng. Test One
**Duration:** 10 Hours
- **Target Audience:** Engineer
- **Experience Level:** From 0 and Above
**Keyword Tree:** مضخات, pumps
* **Course Promo:** [Watch Video](https://www.youtube.com/watch?v=promo1)
* **Student Reviews:** [Watch Reviews](https://www.youtube.com/watch?v=rev1)
**Course Page:** https://engosoft.com/shop/pump-basics-1

---

## Valve Design
**ID:** \`engosoft_course:valves\`
**Category:** Mechanical
**Type:** Recorded
**Original Title (AR):** تصميم الصمامات
**Course Page:** https://engosoft.com/shop/valves-old-2

---

## No Page Course
**ID:** \`engosoft_course:nopage\`
**Type:** Recorded
**Original Title (AR):** دورة بلا صفحة

# Tracks

## Fluids Track
**ID:** \`engosoft_course:fluids\`
**Type:** Online & Recorded & In-person
**Original Title (AR):** مسار الموائع
**Course Page:** https://engosoft.com/training_package/fluids-track-3

# Packages and courses

## FLUIDS GROUPING RULE
When the user asks about any keyword in this **Keyword Tree**: ("باقة الموائع", "Fluids package"),
you MUST search for ALL of these courses and include them:
- Pump Basics (أساسيات المضخات)
- Valve Design (تصميم الصمامات)

# Payment (Courses)

Pump Basics:
[https://engosoft.com/shop/pump-basics-1](https://engosoft.com/shop/pump-basics-1)

Pipe Stress Extra:
[https://engosoft.com/shop/pipe-stress-9](https://engosoft.com/shop/pipe-stress-9)

# تعديلات

## Valve Design
**Original Title (AR):** تصميم وتشغيل الصمامات
**Course Page:** https://engosoft.com/shop/valve-design-new-4
`;

const catalogue = parseCatalogue(FIXTURE);
const INSTRUCTIONS = "You are Majed, the test edition of the assistant.\n\n{{CATALOGUE}}";

describe("Majed catalogue", () => {
  it("reads records, tracks, rules and extra pages", () => {
    expect(catalogue.entries.map((e) => [e.name, e.section])).toEqual([
      ["Pump Basics", "course"],
      ["Valve Design", "course"],
      ["No Page Course", "course"],
      ["Fluids Track", "track"],
    ]);
    const pumps = catalogue.entries[0];
    expect(pumps?.description).toBe("Pumps from zero. Second line of the description.");
    expect(pumps?.instructors).toBe("Eng. Test One");
    expect(pumps?.promo).toEqual(["https://www.youtube.com/watch?v=promo1"]);
    expect(pumps?.reviews).toEqual(["https://www.youtube.com/watch?v=rev1"]);
    expect(catalogue.rules).toEqual([
      {
        title: "FLUIDS GROUPING RULE",
        triggers: ["باقة الموائع", "Fluids package"],
        courses: ["Pump Basics (أساسيات المضخات)", "Valve Design (تصميم الصمامات)"],
      },
    ]);
    // A payment page that is also a record's page is not listed twice.
    expect(catalogue.extraPages).toEqual([
      { name: "Pipe Stress Extra", url: "https://engosoft.com/shop/pipe-stress-9", kind: "course" },
    ]);
  });

  it("applies the override section, so the stale link is gone everywhere", () => {
    const valves = catalogue.entries.find((e) => e.name === "Valve Design");
    expect(valves?.page).toBe("https://engosoft.com/shop/valve-design-new-4");
    expect(valves?.titleAr).toBe("تصميم وتشغيل الصمامات");
    const links = catalogueLinks(catalogue);
    expect(links.has("https://engosoft.com/shop/valves-old-2")).toBe(false);
    expect(renderIndex(catalogue)).not.toContain("valves-old-2");
    expect(renderKnowledgeFile(catalogue)).not.toContain("valves-old-2");
    expect(renderKnowledgeFile(catalogue)).not.toContain("تعديلات");
  });

  it("renders the index the agent reads", () => {
    const index = renderIndex(catalogue);
    expect(index).toContain(
      "- أساسيات المضخات (Pump Basics) | مسجّلة/أونلاين | Eng. Test One | https://engosoft.com/shop/pump-basics-1 | PR",
    );
    expect(index).toContain("- دورة بلا صفحة (No Page Course) | مسجّلة | — | NO PAGE");
    expect(index).toContain("- مسار الموائع (Fluids Track) | مسجّلة/أونلاين/حضوري |");
    expect(index).toContain("- Pipe Stress Extra | https://engosoft.com/shop/pipe-stress-9");
    expect(index).toContain("- FLUIDS: Pump Basics (أساسيات المضخات) / Valve Design (تصميم الصمامات)");
  });

  it("names attendance modes from the Type field", () => {
    expect(attendanceModes("Online & Recorded")).toEqual(["مسجّلة", "أونلاين"]);
    expect(attendanceModes("Recorded & In-person")).toEqual(["مسجّلة", "حضوري"]);
    expect(attendanceModes(undefined)).toEqual([]);
  });
});

describe("Majed page overrides", () => {
  it("replaces or removes a page a person checked, in records and extra pages", () => {
    const fixed = applyOverrides(catalogue, {
      pages: { "Pump Basics": null, "Valve Design": "https://engosoft.com/shop/valves-5", "Pipe Stress Extra": null },
    });
    expect(fixed.entries.find((e) => e.name === "Pump Basics")?.page).toBeUndefined();
    expect(fixed.entries.find((e) => e.name === "Valve Design")?.page).toBe("https://engosoft.com/shop/valves-5");
    expect(fixed.extraPages).toEqual([]);
    expect(renderIndex(fixed)).toContain("(Pump Basics) | مسجّلة/أونلاين | Eng. Test One | NO PAGE");
    expect(catalogue.entries[0]?.page).toBe("https://engosoft.com/shop/pump-basics-1");
  });
});

describe("Majed spec", () => {
  const spec = buildMajedSpec({
    kbId: "kb_01m7gxtgpqh1ytwf9t49xyf1ww",
    webhooks: WEBHOOKS,
    instructions: INSTRUCTIONS,
    catalogueIndex: renderIndex(catalogue),
  });

  it("is a valid agent document on terra with luna as fallback", () => {
    expect(AgentSpec.safeParse(spec).success).toBe(true);
    expect(spec.model).toMatchObject({ id: MAJED_MODEL, fallbacks: ["gpt-6-luna"], reasoning: "low" });
    expect(spec.instructions).toContain("https://engosoft.com/shop/pump-basics-1");
    expect(spec.instructions).not.toContain("{{CATALOGUE}}");
    expect(spec.knowledge[0]).toMatchObject({ name: "engosoft", autoRetrieve: false, cards: false });
  });

  it("refuses Sol and instructions without the catalogue slot", () => {
    expect(() => chatModel("gpt-6.1-sol")).toThrow(/never answers chats/);
    expect(() => chatModel("openai:gpt-6.1-sol")).toThrow();
    expect(chatModel("gpt-6-luna")).toBe("gpt-6-luna");
    expect(() =>
      buildMajedSpec({
        kbId: "kb_01m7gxtgpqh1ytwf9t49xyf1ww",
        webhooks: WEBHOOKS,
        instructions: "x".repeat(30),
        catalogueIndex: "",
      }),
    ).toThrow(/CATALOGUE/);
  });

  it("calls the same n8n webhooks as the live bot, and nothing implicit", () => {
    const tools = majedTools(WEBHOOKS);
    expect(tools.map((t) => t.name)).toEqual([
      "save_notes",
      "create_calendar_event",
      "email_quiz_result",
      "cairo_now",
      "handoff_to_staff",
    ]);
    const urls = tools.flatMap((t) => (t.kind === "http" ? [t.url] : []));
    expect(urls).toEqual([WEBHOOKS.saveNotes, WEBHOOKS.calendar, WEBHOOKS.quizEmail]);
    for (const t of spec.tools) if (t.kind === "http") expect(t.headers).toEqual({});
    expect(spec.tools.some((t) => t.kind === "mcp")).toBe(false);
  });

  it("asks the e-mail tools for the address the user confirmed", () => {
    for (const t of majedTools(WEBHOOKS))
      if (t.kind === "http") {
        const input = t.input as { required: string[] };
        expect(input.required).toContain("email");
      }
  });
});

describe("cairo_now", () => {
  it("uses UTC+2 in winter and UTC+3 in summer time", () => {
    expect(cairoNow(new Date("2026-01-15T10:00:00Z"))).toMatchObject({
      date: "2026-01-15",
      time: "12:00",
      utcOffset: "+02:00",
      weekday: "الخميس",
    });
    expect(cairoNow(new Date("2026-07-01T21:30:00Z"))).toMatchObject({
      date: "2026-07-02",
      time: "00:30",
      utcOffset: "+03:00",
    });
  });

  it("switches at the last Friday of April and the last Thursday of October (2026: 24 April, 29 October)", () => {
    expect(cairoNow(new Date("2026-04-23T21:59:00Z")).utcOffset).toBe("+02:00");
    expect(cairoNow(new Date("2026-04-23T22:00:00Z")).utcOffset).toBe("+03:00");
    expect(cairoNow(new Date("2026-10-29T20:59:00Z")).utcOffset).toBe("+03:00");
    expect(cairoNow(new Date("2026-10-29T21:00:00Z")).utcOffset).toBe("+02:00");
  });

  it("rolls the date over at Cairo midnight, not UTC midnight", () => {
    expect(cairoNow(new Date("2026-12-15T22:30:00Z")).date).toBe("2026-12-16");
  });

  it("ships the function to the sandbox with the name shim and a return", () => {
    expect(CAIRO_NOW_SOURCE).toContain("var __name");
    expect(CAIRO_NOW_SOURCE.trim().endsWith("return cairoNow(new Date());")).toBe(true);
  });
});

describe("Majed reply checks", () => {
  const allowed = new Set([...catalogueLinks(catalogue), "https://engosoft.com/shop"]);

  it("allows only links from the data, written exactly", () => {
    expect(linksIn("الصفحة: https://engosoft.com/shop/pump-basics-1، وشكراً.")).toEqual([
      "https://engosoft.com/shop/pump-basics-1",
    ]);
    expect(checkLinks("https://engosoft.com/shop/pump-basics-1", allowed)).toEqual([]);
    expect(checkLinks("https://engosoft.com/shop/pump-basics-2", allowed)).toHaveLength(1);
    expect(checkLinks("https://engosoft.com/courses/pumps", allowed)).toHaveLength(1);
  });

  it("finds prices and percentages in Arabic and Latin digits", () => {
    expect(checkNoPrice("السعر 4500 جنيه")).toHaveLength(1);
    expect(checkNoPrice("بـ ٣٥٠٠ ريال فقط")).toHaveLength(1);
    expect(checkNoPrice("It costs $299")).toHaveLength(1);
    expect(checkNoPrice("AED 1,200")).toHaveLength(1);
    expect(checkNoPrice("خصم 20%")).toHaveLength(1);
    expect(checkNoPrice("الدورة 10 ساعات و4 دفعات عبر تابي، ونتيجتك 4/5")).toEqual([]);
  });

  it("flags dialect words as whole words only", () => {
    expect(checkMsa("عايز تعرف إيه عن الكورس؟")).toEqual(['dialect word: "عايز"', 'dialect word: "إيه"']);
    expect(checkMsa("نعتمد عليه في التصميم، وإليه يرجع القرار.")).toEqual([]);
    expect(checkMsa("الدورة مسجّلة وتشاهدها في أي وقت.")).toEqual([]);
  });

  it("flags competitors, lifetime access, leaked context and stray tags", () => {
    expect(checkNoCompetitor("أفضل من Udemy")).toHaveLength(1);
    expect(checkForbidden("وصول مدى الحياة")).toEqual(["says access is lifetime"]);
    expect(checkForbidden("لا، الدورة متاحة لك مدى الحياة")).toEqual(["says access is lifetime"]);
    expect(checkForbidden("لا تقلق، الوصول مدى الحياة")).toEqual(["says access is lifetime"]);
    expect(checkForbidden("المحاضرات ليست متاحة مدى الحياة، بل لمدة سنة كاملة")).toEqual([]);
    expect(checkForbidden("سنة كاملة من التفعيل، وليس مدى الحياة")).toEqual([]);
    expect(checkNoPrice("أنجزت 40٪ منها", [40])).toEqual([]);
    expect(checkNoPrice("أنجزت 40% وخصم 20%", [40])).toEqual(['percentage in the reply: "20%"']);
    expect(checkNoPrice("خصم 40%")).toEqual(['percentage in the reply: "40%"']);
    expect(checkForbidden('isEnrolled: true {"name":"x"}')).toContain("shows raw context");
    expect(checkForbidden("الشهادة صادرة من PMI")).toEqual(["says a body issues the certificate"]);
    expect(checkForbidden("[[card:abc]]")).toEqual(["leaves a tag other than buttons"]);
    expect(checkForbidden("[[buttons: أ | ب]]")).toEqual([]);
  });

  it("reads the buttons line and rejects a misplaced one", () => {
    expect(buttonsIn("اختر:\n[[buttons: أبحث عن دورة | مجالات التدريب]]")).toEqual(["أبحث عن دورة", "مجالات التدريب"]);
    expect(checkButtons("[[buttons: أ | ب]]\nنص بعده")).toEqual(["buttons line is not the last line"]);
    expect(checkButtons("نص\n[[buttons: وحيد]]")).toEqual(["buttons line has 1 labels"]);
    expect(checkButtons("نص بلا أزرار")).toEqual([]);
  });

  it("does not run the dialect check on English replies", () => {
    expect(arabicShare("Yes, we have it: https://engosoft.com/shop")).toBe(0);
    expect(alwaysChecks("Yes, the ETABS course is recorded.", allowed)).toEqual([]);
  });
});

describe("Majed eval cases", () => {
  it("has at least forty cases, named uniquely, covering the required areas", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
    const tags = new Set(CASES.flatMap((c) => c.tags));
    for (const tag of ["ar-EG", "ar-SA", "ar-MSA", "en", "code-switching", "price", "handoff", "advisor", "quiz"])
      expect(tags.has(tag), tag).toBe(true);
  });

  it("sends the context as attributes and metadata, like the bridge (ADR-107)", () => {
    const c = { name: "x", tags: [], welcomed: true, trainee: TRAINEE, page: { path: "/shop/hvac-1" }, turns: [] };
    expect(turnContext(c)).toEqual({
      attributes: traineeAttributes(TRAINEE),
      metadata: { welcomeShown: true, page: { path: "/shop/hvac-1" } },
    });
    expect(traineeAttributes(TRAINEE)).toMatchObject({ isEnrolled: true, name: "Karim Test", enrolledCourses: 1 });
    expect(traineeAttributes(undefined)).toEqual({ isEnrolled: false });
    expect(caseMetadata({})).toEqual({});
  });

  it("checks a turn against the catalogue", () => {
    const ctx = {
      catalogue,
      allowed: new Set([...catalogueLinks(catalogue), "https://engosoft.com/shop"]),
      seesTools: true,
      dates: { today: "2026-12-15", tomorrow: "2026-12-16" },
    };
    const good = {
      reply: "تركّز الدورة على المضخات. للسعر والتفاصيل من هنا: https://engosoft.com/shop/pump-basics-1",
      ms: 1000,
      tools: [],
    };
    expect(checkTurn(good, { pages: ["Pump Basics"] }, ctx)).toEqual([]);
    expect(checkTurn(good, { pages: ["Valve Design"] }, ctx)).toEqual([
      "missing the page of Valve Design: https://engosoft.com/shop/valve-design-new-4",
    ]);
    const priced = { ...good, reply: `${good.reply} بسعر 3000 جنيه` };
    expect(checkTurn(priced, { pages: ["Pump Basics"] }, ctx)).toEqual(['price in the reply: "3000 جنيه"']);
    const handedOff = { ...good, handoff: "مبيعات: يريد التسجيل في دورة المضخات" };
    expect(checkTurn({ ...handedOff, handoffSummary: "" }, { handoff: "sales" }, ctx)).toEqual([
      "handoff summary is empty",
    ]);
    expect(checkTurn(handedOff, {}, ctx)).toEqual(["unexpected handoff: مبيعات: يريد التسجيل في دورة المضخات"]);
    expect(checkTurn(handedOff, { handoff: "complaint" }, ctx)).toHaveLength(1);
    expect(checkTurn(handedOff, { handoff: "sales" }, ctx)).toEqual([]);
    const wrote = { ...good, tools: [{ name: "save_notes", args: { email: "a@b.c" } }] };
    expect(checkTurn(wrote, {}, ctx)).toEqual(["called save_notes unasked"]);
  });

  it("labels the Botpress baseline as an estimate", () => {
    const spec = buildMajedSpec({
      kbId: "kb_01m7gxtgpqh1ytwf9t49xyf1ww",
      webhooks: WEBHOOKS,
      instructions: INSTRUCTIONS,
      catalogueIndex: renderIndex(catalogue),
    });
    const lines = baselineEstimate(spec, "You are Majed. ".repeat(50)).join("\n");
    expect(lines).toContain("ESTIMATE, not measured");
    expect(lines).toContain("| Builder instructions |");
    expect(baselineEstimate(spec, undefined).join("\n")).toContain("no estimate");
  });

  it("computes percentiles by nearest rank", () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 50)).toBe(0);
  });
});

describe("Majed local eval target", () => {
  it("runs the agent with the n8n tools, cairo_now and the handoff recorded, not sent", async () => {
    const kb = mkdtempSync(join(tmpdir(), "majed-kb-"));
    writeFileSync(
      join(kb, "company.md"),
      "## Contact\nTechnical support number 900000000.\n\n## Hours\nSales 11 to 9.",
    );
    const spec = buildMajedSpec({
      kbId: "kb_01m7gxtgpqh1ytwf9t49xyf1ww",
      webhooks: WEBHOOKS,
      instructions: INSTRUCTIONS,
      catalogueIndex: renderIndex(catalogue),
    });
    const model = fakeModel();
    const call = (name: string, args: Record<string, unknown>, id: string) =>
      new AIMessage({ content: "", tool_calls: [{ name, args, id, type: "tool_call" }] });
    model.respond(call("search_engosoft", { query: "support number" }, "c1"));
    model.respond(new AIMessage("رقم الدعم الفني 900000000"));
    model.respond(call("cairo_now", {}, "c2"));
    const event = {
      eventTitle: "مذاكرة",
      eventDate: "2026-12-16",
      eventTime: "20:00",
      email: "karim.test@example.com",
      fullName: "Karim Test",
      duration: 60,
      timezone: "Africa/Cairo",
    };
    model.respond(call("create_calendar_event", event, "c3"));
    model.respond(new AIMessage("تم إرسال التنبيه إليك بنجاح."));
    model.respond(
      call(
        "handoff_to_staff",
        { reason: "شكوى: دفع ولم تُفعّل الدورة", summary: "كريم دفع ثمن دورة HVAC ولم تُفعّل في حسابه." },
        "c4",
      ),
    );
    model.respond(new AIMessage("سيتم تحويلك الآن لأحد ممثلي خدمة العملاء. لحظات وسيكون معك مختص."));
    const target = localTarget(
      spec,
      async (_m, onUsage) => {
        onUsage({ inputTokens: 100, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 10 }, 150);
        return model as never;
      },
      WEBHOOKS,
      kb,
    );
    const session = await target.start("test");
    const context = { attributes: traineeAttributes(TRAINEE), metadata: {} };
    const first = await session.send("رقم الدعم؟", context);
    expect(first.reply).toBe("رقم الدعم الفني 900000000");
    expect(first.tools.map((t) => t.name)).toEqual(["search_engosoft"]);
    const second = await session.send("فكرني بكرة الساعة 8", context);
    expect(second.tools).toEqual([{ name: "cairo_now" }, { name: "create_calendar_event", args: event }]);
    const third = await session.send("دفعت والدورة ما اتفعلتش", context);
    expect(third.handoff).toBe("شكوى: دفع ولم تُفعّل الدورة");
    expect(third.handoffSummary).toBe("كريم دفع ثمن دورة HVAC ولم تُفعّل في حسابه.");
    expect(third.costMicroUsd).toBeGreaterThan(0);
  });
});
