import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { BOT, json, mockAgents, SHOT_TIME, SHOTS_DIR, WS } from "./agents-fixtures";
import { DEALS, mockCrm, SUMMARY } from "./crm-fixtures";
import { mockInbox, OPEN_THREAD } from "./inbox-fixtures";
import { say } from "./say";
import { mockWebChat } from "./web-chat-fixtures";

/**
 * The product pictures on the public site (docs/marketing/asset-sources.md): the same screens and the
 * same mock API as the review shots, with the sample data in one language. Each edition of the site
 * speaks its own language only (owner, 2026-12-24), and the review fixtures mix the two on purpose.
 * Writes files, compares nothing: the review specs own the baselines.
 */
type Edition = "en" | "ar";

const WORDS: Record<Edition, readonly [string, string][]> = {
  en: [
    ["خط المبيعات", "Sales line"],
    ["مي عبد الله", "Mai Abdallah"],
    ["متى يصل طلبي رقم ORD-2026-45123؟", "When does my order ORD-2026-45123 arrive?"],
    ["Omar الشريف", "Omar Sherif"],
    ["السلام عليكم، عايز أعرف تفاصيل الكورس", "Hi, is there a place left on Thursday?"],
    ["تمام، هبعتلك الفاتورة النهارده", "Of course, I will send the invoice today"],
    ["السلام عليكم، طلبت من عندكم الأسبوع اللي فات وماوصلنيش", "Hi, I ordered last week and it has not arrived"],
    ["أهلاً بك يا مي. ممكن رقم الطلب علشان أراجعه؟", "Hi Mai. Can I have the order number so I can check it?"],
    [
      "طلبك خرج للشحن امبارح، وهيوصل خلال يومين. هحوّلك لزميلي لو محتاجة تفاصيل أكتر.",
      "It shipped yesterday and arrives within two days. I can bring in a colleague if you need more detail.",
    ],
    [
      "أهلاً يا مي، أنا إيهاب من فريق المبيعات. بشوف الشحنة حالاً.",
      "Hi Mai, this is Nour from the sales team. I am checking the shipment now.",
    ],
    ["ولو احتجتي أي حاجة تانية أنا موجود", "Anything else you need, I am here"],
    ["عميلة مميزة، آخر طلب 3 مرات. لو في تأخير نعوضها بكوبون.", "Regular customer. If it is late, offer a coupon."],
    ["دبلومة تحليل البيانات", "Company plan, 12 people"],
    ["إرسال عرض السعر النهائي", "Send the final quote"],
    ["أحمد سمير", "Ahmed Samir"],
    ["تدريب فريق المبيعات", "Sales team training"],
    ["مكالمة تعريفية", "Intro call"],
    ["ينتظر موافقة الإدارة", "Waiting for their approval"],
    ["سارة محمود", "Sara Mahmoud"],
    ["اشتراك سنوي", "Yearly membership"],
    ["دردشة الموقع", "Website chat"],
    ["مساعد أكاديمية التدريب الهندسي", "Oasis Store assistant"],
    ["ماجد", "Oasis"],
    ["أهلًا بك، أقدر أساعدك تختار الدورة المناسبة لمسارك.", "Hi! I can help you choose the plan that suits you."],
    ["عايز أتعلم Revit", "Compare the plans"],
    ["مواعيد الدورات القادمة", "Can I book a call?"],
    ["هل الشهادة معتمدة؟", "Can I cancel later?"],
    ["خصم الشتاء على كل الدورات حتى نهاية الشهر", "Winter offer on every plan until the end of the month"],
    ["انسخ الرمز", "Copy the code"],
    ["مساعد خدمة العملاء", "Customer support"],
    [
      "يجيب عن أسئلة الطلبات والشحن والاسترجاع، ويحوّل المحادثة إلى موظف عند الحاجة.",
      "Answers questions about orders, delivery and returns, and brings in a person when needed.",
    ],
    [
      "طلبك رقم 10482 خرج للشحن، ويصل خلال يومين إلى ثلاثة أيام عمل.",
      "Order 10482 has shipped. It arrives in two to three working days.",
    ],
    ["موعد توصيل الطلب", "order delivery time"],
    ["متى يصل طلبي رقم 10482؟", "When does my order 10482 arrive?"],
  ],
  ar: [
    ["Visitor 4821", "زائر ٤٨٢١"],
    ["Do you ship to Riyadh and how long does it take?", "هل توصلون إلى الرياض؟ وكم يستغرق التوصيل؟"],
    ["Omar الشريف", "عمر الشريف"],
    ["السلام عليكم، عايز أعرف تفاصيل الكورس", "السلام عليكم، هل بقي مكان يوم الخميس؟"],
    ["Sara Al-Mansouri", "سارة المنصوري"],
    ["تمام، هبعتلك الفاتورة النهارده", "بالتأكيد، سأرسل إليك الفاتورة اليوم"],
    ["Website", "الموقع"],
    [
      "السلام عليكم، طلبت من عندكم الأسبوع اللي فات وماوصلنيش",
      "السلام عليكم، طلبتُ منكم الأسبوع الماضي ولم يصلني الطلب",
    ],
    ["أهلاً بك يا مي. ممكن رقم الطلب علشان أراجعه؟", "أهلًا بك يا مي. ما رقم الطلب لأراجعه؟"],
    [
      "طلبك خرج للشحن امبارح، وهيوصل خلال يومين. هحوّلك لزميلي لو محتاجة تفاصيل أكتر.",
      "خرج طلبك للشحن أمس، ويصلك خلال يومين. ويمكنني تحويلك إلى زميلي إن أردتِ تفاصيل أكثر.",
    ],
    ["The agent asked for a person", "طلب الوكيل موظفًا"],
    [
      "أهلاً يا مي، أنا إيهاب من فريق المبيعات. بشوف الشحنة حالاً.",
      "أهلًا يا مي، معك نور من فريق المبيعات. أتابع الشحنة الآن.",
    ],
    ["ولو احتجتي أي حاجة تانية أنا موجود", "وأنا هنا إن احتجتِ أي شيء آخر"],
    ["عميلة مميزة، آخر طلب 3 مرات. لو في تأخير نعوضها بكوبون.", "عميلة دائمة. إن تأخر الطلب نعوضها بقسيمة."],
    ["Nour Hassan", "نور حسن"],
    ["دبلومة تحليل البيانات", "باقة شركات، ١٢ شخصًا"],
    ["Annual support plan", "باقة دعم سنوية"],
    ["Layla Hassan", "ليلى حسن"],
    ["Workshop for 40 people", "ورشة لأربعين شخصًا"],
    ["Omar Khaled", "عمر خالد"],
    ["مساعد أكاديمية التدريب الهندسي", "مساعد متجر الواحة"],
    ["ماجد", "الواحة"],
    ["أهلًا بك، أقدر أساعدك تختار الدورة المناسبة لمسارك.", "أهلًا بك! أساعدك في اختيار الباقة المناسبة لك."],
    ["عايز أتعلم Revit", "قارن بين الباقات"],
    ["مواعيد الدورات القادمة", "هل يمكنني حجز مكالمة؟"],
    ["هل الشهادة معتمدة؟", "هل يمكنني الإلغاء لاحقًا؟"],
    ["خصم الشتاء على كل الدورات حتى نهاية الشهر", "عرض الشتاء على كل الباقات حتى نهاية الشهر"],
    ["Oasis Store", "متجر الواحة"],
    [
      "Checks whether an order can be returned and explains the next steps.",
      "يتحقق من إمكانية إرجاع الطلب ويشرح الخطوات التالية.",
    ],
    ["Order status and delivery estimate by order number.", "حالة الطلب وموعد التوصيل برقم الطلب."],
    ["Shipping, returns and payment policies, in Arabic and English.", "سياسات الشحن والاسترجاع والدفع."],
    ["Opens a support ticket in the help desk for the team to follow up.", "يفتح تذكرة دعم ليتابعها الفريق."],
    ["Passes the chat to a support agent when the customer asks for one.", "يحوّل المحادثة إلى موظف حين يطلب العميل."],
  ],
};

/** More deals than the review fixture has, so the board reads as a working day. Column by column. */
const MORE: readonly {
  stage: number;
  title: [string, string];
  contact: [string, string];
  step?: [string, string];
  amount?: number;
}[] = [
  {
    stage: 1,
    title: ["Team of 6, monthly", "فريق من ٦، شهري"],
    contact: ["Huda Nasser", "هدى ناصر"],
    step: ["Ask about the start date", "سؤالها عن موعد البدء"],
    amount: 9_600,
  },
  {
    stage: 1,
    title: ["Trial for a new branch", "تجربة لفرع جديد"],
    contact: ["Karim Adel", "كريم عادل"],
    step: ["Send the guide", "إرسال الدليل"],
  },
  {
    stage: 2,
    title: ["Plan for 50 people", "باقة لخمسين شخصًا"],
    contact: ["Reem Saleh", "ريم صالح"],
    step: ["Call on Sunday", "اتصال يوم الأحد"],
    amount: 38_000,
  },
  {
    stage: 2,
    title: ["Yearly plan", "باقة سنوية"],
    contact: ["Yousef Ali", "يوسف علي"],
    step: ["Confirm the number", "تأكيد العدد"],
    amount: 7_200,
  },
  {
    stage: 3,
    title: ["Three branches", "ثلاثة فروع"],
    contact: ["Dina Fouad", "دينا فؤاد"],
    step: ["Meet the manager", "مقابلة المدير"],
    amount: 64_000,
  },
  {
    stage: 4,
    title: ["Setup and training", "تجهيز وتدريب"],
    contact: ["Tarek Hamdy", "طارق حمدي"],
    step: ["Send the plan", "إرسال الخطة"],
    amount: 22_500,
  },
  {
    stage: 4,
    title: ["Contract renewal", "تجديد عقد"],
    contact: ["Salma Fathy", "سلمى فتحي"],
    step: ["Follow up on the quote", "متابعة عرض السعر"],
    amount: 31_000,
  },
  {
    stage: 5,
    title: ["Group contract", "عقد مجموعة"],
    contact: ["Faisal Omar", "فيصل عمر"],
    step: ["Agree the start date", "الاتفاق على موعد البدء"],
    amount: 120_000,
  },
];

const STAGES = ["New", "Contacted", "Qualified", "Proposal", "Negotiation"];

async function moreDeals(page: Page, edition: Edition) {
  const at = edition === "en" ? 0 : 1;
  await page.route(`**/v1/workspaces/${WS}/deals?**`, (route) => {
    const make = (d: (typeof MORE)[number], i: number) => ({
      ...DEALS[4],
      id: `deal_01m9es2j2qzp9vvvrfg07epa${50 + i}`,
      stageId: `${(DEALS[4]?.stageId ?? "").slice(0, -1)}${d.stage}`,
      stageName: STAGES[d.stage - 1],
      title: d.title[at],
      contactName: d.contact[at],
      nextStep: d.step?.[at] ?? null,
      needsAttention: !d.step,
      value: d.amount ? { amountMinor: d.amount * 100, currency: "EGP" } : null,
    });
    return json(route, 200, { data: [...DEALS, ...MORE.map(make)], nextCursor: null });
  });
  const pick = (stage: number) => MORE.filter((d) => d.stage === stage);
  await page.route(`**/v1/workspaces/${WS}/deals/summary**`, (route) =>
    json(route, 200, {
      ...SUMMARY,
      open: DEALS.length + MORE.length,
      openByStage: SUMMARY.openByStage.map((x, i) => ({ ...x, count: x.count + pick(i + 1).length })),
      openTotalsByStage: [
        ...SUMMARY.openTotalsByStage.filter((x) => x.currency !== "EGP"),
        ...SUMMARY.openByStage.flatMap((x, i) => {
          const had = SUMMARY.openTotalsByStage.find((y) => y.stageId === x.stageId && y.currency === "EGP");
          const amountMinor = pick(i + 1).reduce((n, d) => n + (d.amount ?? 0) * 100, had?.amountMinor ?? 0);
          return amountMinor ? [{ stageId: x.stageId, currency: "EGP", amountMinor }] : [];
        }),
      ],
    }),
  );
}

/** Swaps the sample data on its way into the page, longest first so a name inside a sentence is safe. */
async function speak(page: Page, edition: Edition) {
  const words = [
    ...WORDS[edition],
    ['"language":"ar"', `"language":"${edition}"`] as [string, string],
    ['"hasFailedSend":true', '"hasFailedSend":false'] as [string, string],
  ];
  await page.addInitScript(
    (pairs) => {
      const real = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const res = await real(...args);
        const type = res.headers.get("content-type") ?? "";
        if (res.status === 204 || !/json|event-stream/.test(type)) return res;
        let text = await res.text();
        for (const [from, to] of pairs) text = text.replaceAll(from, to);
        return new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers });
      };
    },
    words.sort((a, b) => b[0].length - a[0].length),
  );
}

const SHOTS: { name: string; route: string; ready: (page: Page, edition: Edition) => Promise<void> }[] = [
  {
    name: "create",
    route: `/w/${WS}/new-agent`,
    ready: async (page, edition) => {
      await page.getByPlaceholder(await say(page, "agentsHome.create.websitePlaceholder")).fill("oasis-store.example");
      await page
        .getByLabel(await say(page, "agentsHome.create.purpose"))
        .fill(
          edition === "en"
            ? "Answer questions about orders, delivery and returns. Suggest products. Bring in a person when the customer asks."
            : "يجيب عن أسئلة الطلبات والتوصيل والاسترجاع، ويقترح المنتجات، ويستدعي موظفًا حين يطلب العميل.",
        );
    },
  },
  {
    name: "learn",
    route: `/w/${WS}/new-agent`,
    ready: async (page) => {
      await page.getByPlaceholder(await say(page, "agentsHome.create.websitePlaceholder")).fill("oasis-store.example");
      await page.getByRole("button", { name: await say(page, "agentsHome.create.submit") }).click();
      await expect(page.getByRole("button", { name: await say(page, "agentsHome.build.proceed") })).toBeVisible();
    },
  },
  {
    name: "test",
    route: `/w/${WS}/b/${BOT}/test`,
    ready: async (page, edition) => {
      await page
        .getByRole("textbox", { name: await say(page, "build.test.messageLabel") })
        .fill(edition === "en" ? "When does my order 10482 arrive?" : "متى يصل طلبي رقم 10482؟");
      await page.keyboard.press("Enter");
      await expect(page.getByText(await say(page, "build.test.runOf", { n: 1, total: 1 }))).toBeVisible();
      await page.waitForLoadState("networkidle");
      for (const node of await page.locator(".react-flow__node").all()) await expect(node).toBeVisible();
      // The graph fits itself once more after the run lands.
      await page.waitForTimeout(1200);
    },
  },
  {
    name: "inbox",
    route: `/w/${WS}/inbox?thread=${OPEN_THREAD}`,
    ready: async (page) => expect(page.getByRole("log")).toContainText("ORD-2026-45123"),
  },
  {
    name: "deals",
    route: `/w/${WS}/deals`,
    ready: async (page) => expect(page.getByText(/12 people|١٢ شخصًا/)).toBeVisible(),
  },
  {
    name: "webchat",
    route: `/w/${WS}/b/${BOT}/web-chat`,
    ready: async (page) => {
      await page.getByRole("button", { name: /^(Chat|الدردشة)$/ }).click();
      await expect(page.getByText(/Shows on this page|يظهر في هذه الصفحة/)).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(300);
    },
  },
];

for (const shot of SHOTS) {
  for (const edition of ["en", "ar"] as const) {
    test(`marketing ${shot.name} ${edition}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
      await page.addInitScript((l) => {
        localStorage.setItem("wakeel-studio-theme", "light");
        localStorage.setItem("wakeel-studio-locale", l);
      }, edition);
      await speak(page, edition);
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockAgents(page, "default");
      await mockInbox(page, "default");
      await mockCrm(page, "default");
      await moreDeals(page, edition);
      await mockWebChat(page, "default");
      await page.clock.setFixedTime(SHOT_TIME);
      await page.goto(shot.route);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      await shot.ready(page, edition);
      mkdirSync(`${SHOTS_DIR}/marketing`, { recursive: true });
      await page.screenshot({ path: `${SHOTS_DIR}/marketing/${shot.name}-${edition}.png` });
    });
  }
}
