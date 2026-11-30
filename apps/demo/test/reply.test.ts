import type { TranscriptEntry } from "@wakeel/ui";
import { afterEach, describe, expect, test, vi } from "vitest";
import { answerAt, answerText, copyText, messageText, orderAnswers, plainText } from "../src/client/reply";

/**
 * The demo page's answers, from the Engosoft demo on 2026-11-30: the bot wrote a course's details,
 * then its picture, then "how shall we go on?" with buttons, and the page showed them in that order.
 * The picture belongs on top; copy and reply took only the last question.
 */

let n = 0;
const bot = (payload: Record<string, unknown>): TranscriptEntry => ({
  kind: "message",
  key: `m${++n}`,
  direction: "out",
  payload: payload as never,
  citations: [],
  live: true,
});
const user = (text: string): TranscriptEntry => ({
  kind: "message",
  key: `u${++n}`,
  direction: "in",
  payload: { type: "text", text, format: "plain" },
  citations: [],
  live: false,
});
const partial = (text: string): TranscriptEntry => ({ kind: "partial", key: `p${++n}`, text });
const footer = (): TranscriptEntry => ({
  kind: "footer",
  key: `f${++n}`,
  durationMs: 1,
  status: "ok",
  turnId: undefined,
});

const details = bot({
  type: "text",
  format: "markdown",
  text: "أنصحك بـ**المسار الاحترافي للـBIM الإنشائي** [[c1]]\n\n**ماذا ستتمكن من فعله؟**\n- إنشاء نموذج على Revit Structure.",
});
const picture = bot({
  type: "image",
  url: "https://engosoft.com/web/image/product.template/2102/image_512",
  alt: "BIM",
});
const question = bot({
  type: "choice",
  text: "كيف تحب أن نكمل؟",
  options: [{ label: "عرض الأسعار", value: "prices" }],
});
const types = (items: TranscriptEntry[]) =>
  items.map((e) => (e.kind === "message" ? (e.payload as { type: string }).type : e.kind));

describe("answer order", () => {
  test("production: details, picture, question become picture, details, question", () => {
    expect(types(orderAnswers([user("BIM"), details, picture, question, footer()]))).toEqual([
      "text",
      "image",
      "text",
      "choice",
      "footer",
    ]);
    const ordered = orderAnswers([user("BIM"), details, picture, question]);
    expect(ordered[1]).toBe(picture);
    expect(ordered[2]).toBe(details);
  });

  test("each answer is ordered on its own; the visitor's messages never move", () => {
    const first = [details, picture];
    const second = [question, bot({ type: "image", url: "https://e.com/2.png" })];
    const out = orderAnswers([user("1"), ...first, footer(), user("2"), ...second]);
    expect(types(out)).toEqual(["text", "image", "text", "footer", "text", "image", "choice"]);
  });

  test("a question keeps its place: text written after it stays after it", () => {
    const name = bot({ type: "text", format: "markdown", text: "ما اسمك الكريم؟" });
    const asked = user("1");
    expect(orderAnswers([asked, question, name])).toEqual([asked, question, name]);
  });

  test("a picture that arrives while text is still being written goes above it", () => {
    expect(types(orderAnswers([user("1"), partial("أنصحك"), picture]))).toEqual(["text", "image", "partial"]);
  });

  test("a picture streamed before its message is final goes above the text too (ADR-070)", () => {
    const streamed: TranscriptEntry = {
      kind: "partial",
      key: "turn_1:3:1",
      text: "",
      image: { url: "https://engosoft.com/web/image/product.template/1109/image_512" },
    };
    const text = partial("دورة CFM");
    const out = orderAnswers([user("1"), text, streamed]);
    expect(out.slice(1)).toEqual([streamed, text]);
  });

  test("pictures keep their order, and so does everything else", () => {
    const card = bot({ type: "card", title: "Revit", actions: [] });
    const carousel = bot({ type: "carousel", items: [] });
    const a = bot({ type: "image", url: "https://e.com/a.png" });
    const b = bot({ type: "image", url: "https://e.com/b.png" });
    const dropdown = bot({ type: "dropdown", text: "المدينة؟", options: [] });
    const out = orderAnswers([dropdown, card, a, carousel, b]);
    expect(out).toEqual([a, b, dropdown, card, carousel]);
  });

  test("an answer already in order is left as it is", () => {
    const items = [user("1"), picture, details, question, footer()];
    expect(orderAnswers(items)).toEqual(items);
  });

  test("an empty transcript", () => {
    expect(orderAnswers([])).toEqual([]);
  });
});

describe("the words of an answer", () => {
  test("copy and reply take the whole answer, in the order it is shown, without markup", () => {
    const ordered = orderAnswers([user("BIM"), details, picture, question]);
    const answer = answerAt(ordered, ordered.length - 1);
    expect(answer).toHaveLength(3);
    expect(answerText(answer)).toBe(
      "أنصحك بـالمسار الاحترافي للـBIM الإنشائي\n\nماذا ستتمكن من فعله؟\n• إنشاء نموذج على Revit Structure.\n\nكيف تحب أن نكمل؟",
    );
  });

  test("an answer stops at the visitor's message before it", () => {
    const items = [details, user("و؟"), question];
    expect(answerAt(items, 2)).toEqual([question]);
  });

  test("a picture with a caption gives its caption; without one, nothing", () => {
    expect(messageText({ type: "image", url: "https://e.com/a.png", caption: "دورة Revit" })).toBe("دورة Revit");
    expect(messageText({ type: "image", url: "https://e.com/a.png", alt: "x" })).toBe("");
  });

  test("a card and a carousel give their titles and lines", () => {
    expect(messageText({ type: "card", title: "Revit", subtitle: "السعر: 5,000 جنيه" })).toBe(
      "Revit\nالسعر: 5,000 جنيه",
    );
    expect(
      messageText({
        type: "carousel",
        items: [
          { title: "A", actions: [] },
          { title: "B", subtitle: "x", actions: [] },
        ],
      }),
    ).toBe("A\n\nB\nx");
  });
});

describe("plain text", () => {
  test.each([
    ["bold and citations", "**السعر:** 5,000 جنيه [[c2]]", "السعر: 5,000 جنيه"],
    ["a link keeps its address", "[صفحة المسار](https://engosoft.com/t/1)", "صفحة المسار (https://engosoft.com/t/1)"],
    ["a bare link stays", "https://engosoft.com/t/1", "https://engosoft.com/t/1"],
    ["headings and bullets", "## Revit\n- أ\n* ب", "Revit\n• أ\n• ب"],
    ["italic and code", "خصم *محدود* على `P6`", "خصم محدود على P6"],
    ["numbers with asterisks are not italic", "2*3 = 6", "2*3 = 6"],
    ["a table reads as rows", "| الدورة | السعر |\n|---|---:|\n| Revit | 5,000 |", "الدورة | السعر\nRevit | 5,000"],
    ["mixed direction text is kept", "كورس **Primavera P6** فيه 3 مستويات", "كورس Primavera P6 فيه 3 مستويات"],
  ])("%s", (_name, input, expected) => {
    expect(plainText(input)).toBe(expected);
  });
});

/** Just enough of a document for the select-and-copy fallback. */
function fakeDocument(copies: boolean | "throws") {
  const appended: { value: string; removed: boolean }[] = [];
  const doc = {
    createElement: () => {
      const el = {
        value: "",
        className: "",
        removed: false,
        setAttribute: () => {},
        select: () => {},
        setSelectionRange: () => {},
        remove() {
          el.removed = true;
        },
      };
      return el;
    },
    body: { appendChild: (el: { value: string; removed: boolean }) => appended.push(el) },
    execCommand: () => {
      if (copies === "throws") throw new Error("not allowed");
      return copies;
    },
  };
  return { doc: doc as unknown as Document, appended };
}

describe("copying", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("the Clipboard API when it works", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { doc, appended } = fakeDocument(false);
    expect(await copyText("مرحبا", doc)).toBe(true);
    expect(writeText).toHaveBeenCalledWith("مرحبا");
    expect(appended).toHaveLength(0);
  });

  test("select-and-copy when the Clipboard API refuses (a phone's in-app browser)", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => Promise.reject(new Error("NotAllowed")) } });
    const { doc, appended } = fakeDocument(true);
    expect(await copyText("مرحبا", doc)).toBe(true);
    expect(appended[0]?.value).toBe("مرحبا");
    expect(appended[0]?.removed).toBe(true);
  });

  test("select-and-copy when there is no Clipboard API", async () => {
    vi.stubGlobal("navigator", {});
    const { doc } = fakeDocument(true);
    expect(await copyText("x", doc)).toBe(true);
  });

  test("false when neither works, so the page can say so", async () => {
    vi.stubGlobal("navigator", {});
    expect(await copyText("x", fakeDocument(false).doc)).toBe(false);
    const throwing = fakeDocument("throws");
    expect(await copyText("x", throwing.doc)).toBe(false);
    expect(throwing.appended[0]?.removed).toBe(true);
  });
});
