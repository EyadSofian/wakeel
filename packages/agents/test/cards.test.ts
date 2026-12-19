import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { newId, type PageMeta } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { cardCode, cardsFor, createCardLedger, createTagFilter, pageCard, stripCardTags } from "../src/cards";
import type { KnowledgeHit } from "../src/ports";
import { CARDS_RULE } from "../src/prompt";
import { runTurn } from "../src/run";
import { harness, spec } from "./fakes";

/** ADR-093 §2–§4: page cards come only from this turn's hits, and tags never reach the reader. */

const coursePage: PageMeta = {
  url: "https://academy.example.com/ar/courses/facility-management",
  title: "دبلومة إدارة المرافق المعتمدة",
  description: "برنامج تدريبي معتمد في إدارة المرافق.",
  image: "https://academy.example.com/img/fm.webp",
  kind: "course",
  price: { amount: "12500", currency: "EGP" },
  startDate: "2027-01-15",
  siteName: "أكاديمية النخبة",
};
const routerPage: PageMeta = {
  url: "https://nilenet.example/shop/router-500",
  title: "Ultra Fiber 500 Home Router",
  description: "Wi-Fi 6 router for fibre lines up to 500 Mbps, with four gigabit ports and an app.",
  image: "https://cdn.nilenet.example/img/router-500.jpg",
  kind: "product",
};

const hit = (page: PageMeta | undefined, text = "نص", documentId = newId("doc")): KnowledgeHit => ({
  text,
  source: page?.title ?? "file.pdf",
  score: 0.9,
  documentId,
  ...(page ? { page } : {}),
});

describe("the card ledger", () => {
  test("offers a code only for pages with an address, a title and a picture", () => {
    const ledger = createCardLedger();
    const withPicture = hit(coursePage);
    const noPicture = hit({ ...routerPage, image: undefined });
    const noPage = hit(undefined);
    const codes = ledger.offer([withPicture, noPicture, noPage], true);
    expect(codes).toEqual([cardCode(withPicture.documentId as string), undefined, undefined]);
    expect(ledger.resolve(codes[0] as string)).toEqual(pageCard(withPicture.documentId as string, coursePage as never));
  });

  test("prices off for a knowledge entry (ADR-122): the card keeps the date or description, never the price", () => {
    const ledger = createCardLedger();
    const dated = hit(coursePage);
    const undated = hit({
      ...routerPage,
      url: "https://nilenet.example/shop/r2",
      price: { amount: "3499", currency: "EGP" },
    });
    const [a, b] = ledger.offer([dated, undated], true, false);
    const cardA = ledger.resolve(a as string);
    const cardB = ledger.resolve(b as string);
    expect(cardA?.subtitle).toBe("2027-01-15");
    expect(cardB?.subtitle).toBe(routerPage.description);
    expect(JSON.stringify([cardA, cardB])).not.toMatch(/12,500|3,499|EGP/);
    expect(cardA).toEqual(pageCard(dated.documentId as string, coursePage as never, { price: false }));
  });

  test("prices stay on by default", () => {
    const ledger = createCardLedger();
    const [code] = ledger.offer([hit(coursePage)], true);
    expect(ledger.resolve(code as string)?.subtitle).toBe("12,500 EGP · 2027-01-15");
  });

  test("cards switched off for a knowledge entry: no code", () => {
    const ledger = createCardLedger();
    expect(ledger.offer([hit(coursePage)], false)).toEqual([undefined]);
  });

  test("a picture two pages share is the site's default image: neither is a card", () => {
    const ledger = createCardLedger();
    const logo = "https://academy.example.com/og-default.jpg";
    const a = hit({ ...coursePage, image: logo });
    const b = hit({ ...coursePage, url: "https://academy.example.com/about", title: "من نحن", image: logo });
    const [codeA] = ledger.offer([a], true);
    expect(codeA).toBeDefined();
    expect(ledger.offer([b], true)).toEqual([undefined]);
    // Offered before the second page was seen, but resolved after: still not shown.
    expect(ledger.resolve(codeA as string)).toBeUndefined();
  });

  test("a card is the page: title, price and date line, picture, and the site's host as the link", () => {
    const id = newId("doc");
    expect(pageCard(id, coursePage as never)).toEqual({
      title: "دبلومة إدارة المرافق المعتمدة",
      subtitle: "12,500 EGP · 2027-01-15",
      imageUrl: "https://academy.example.com/img/fm.webp",
      actions: [{ type: "url", label: "academy.example.com", value: coursePage.url }],
      source: { kind: "kb_page", documentId: id },
    });
    expect(pageCard(id, routerPage as never).subtitle).toBe(routerPage.description);
  });

  test("at most three cards, each page once, unknown codes dropped and reported", () => {
    const ledger = createCardLedger();
    const pages = [0, 1, 2, 3].map((i) =>
      hit({ ...routerPage, url: `${routerPage.url}-${i}`, image: `${routerPage.image}?v=${i}` }),
    );
    const codes = ledger.offer(pages, true) as string[];
    const cards = cardsFor([codes[0], codes[0], "zzzzzz", codes[1], codes[2], codes[3]] as string[], ledger);
    expect(cards.map((c) => c.actions[0]?.value)).toEqual([0, 1, 2].map((i) => `${routerPage.url}-${i}`));
    expect(ledger.dropped()).toContain("zzzzzz");
  });

  test("no code ever resolves to an address that is not one of the turn's pages", () => {
    const ledger = createCardLedger();
    const hits = [hit(coursePage), hit(routerPage), hit(undefined)];
    ledger.offer(hits, true);
    const known = new Set(hits.flatMap((h) => (h.page ? [h.page.url, h.page.image] : [])));
    const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
    const guesses = Array.from({ length: 2000 }, (_, i) =>
      Array.from({ length: 6 }, (_, j) => alphabet[(i * 7 + j * 13 + i * j) % alphabet.length]).join(""),
    );
    for (const card of cardsFor([...guesses, ...hits.map((h) => cardCode(h.documentId as string))], ledger)) {
      expect(known.has(card.actions[0]?.value as string)).toBe(true);
      expect(known.has(card.imageUrl as string)).toBe(true);
    }
  });
});

describe("taking tags out of the text", () => {
  const reply =
    "أنصحك بدبلومة إدارة المرافق المعتمدة، مدتها ثمانية أسابيع.\n[[card:7k2m9q]]\nالسعر 12,500 جنيه وتبدأ في يناير. See also [[card:ab12cd]] the router.\nآخر سطر [[x]] و [[card: لا]]";
  const expected =
    "أنصحك بدبلومة إدارة المرافق المعتمدة، مدتها ثمانية أسابيع.\nالسعر 12,500 جنيه وتبدأ في يناير. See also the router.\nآخر سطر [[x]] و [[card: لا]]";

  test("the whole text: tags out, a tag alone on its line takes its line, other brackets stay", () => {
    expect(stripCardTags(reply)).toEqual({ text: expected, codes: ["7k2m9q", "ab12cd"] });
  });

  test("the same result however the stream is cut, and `[[card:` is never shown", () => {
    for (const size of [1, 2, 3, 5, 7, 11, 40]) {
      const filter = createTagFilter();
      let shown = "";
      const codes: string[] = [];
      for (let i = 0; i < reply.length; i += size) {
        const out = filter.push(reply.slice(i, i + size));
        shown += out.text;
        codes.push(...out.codes);
        expect(shown).not.toMatch(/\[\[card:[0-9a-z]{1,16}\]\]/i);
        // While a tag is being written nothing of it shows: `[[card:7k` is held, not shown.
        expect(shown).not.toMatch(/\[\[card:[0-9a-z]+$/i);
      }
      shown += filter.end();
      expect(shown, `pieces of ${size}`).toBe(expected);
      expect(codes).toEqual(["7k2m9q", "ab12cd"]);
    }
  });

  test("text that only looked like the start of a tag is shown when it turns out not to be one", () => {
    const filter = createTagFilter();
    // Trailing spaces wait with it: they go with a tag if one follows.
    expect(filter.push("قائمة [[").text).toBe("قائمة");
    expect(filter.push("ملاحظة]]").text).toBe(" [[ملاحظة]]");
    expect(filter.push(" [[ca").text).toBe("");
    expect(filter.end()).toBe(" [[ca");
  });
});

describe("runTurn with page cards", () => {
  const course = hit(coursePage, "دبلومة إدارة المرافق: ثمانية أسابيع، 12,500 جنيه.");
  const faq = hit(undefined, "الدفع بالتقسيط متاح.");
  const router = hit(routerPage, "Ultra Fiber 500: Wi-Fi 6.");
  const code = cardCode(course.documentId as string);
  const auto = (cards = true) =>
    spec({
      knowledge: [
        {
          kbId: spec().knowledge[0]?.kbId as string,
          name: "courses",
          description: "Course pages from the website.",
          autoRetrieve: true,
          cards,
        },
      ],
    });

  test("passages carry codes, the rule is in the system prompt, and the card comes only from the turn's hits", async () => {
    const h = harness({ hits: [course, faq, router] });
    const model = h.models.get("test-main");
    model?.respond(
      new AIMessage(
        `الدبلومة المناسبة ليك هي إدارة المرافق المعتمدة.\n[[card:${code}]]\n[[card:zzzzzz]]\nمدتها ثمانية أسابيع.`,
      ),
    );
    const result = await runTurn({
      spec: auto(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_cards",
      input: { kind: "message", text: "عايز كورس إدارة مرافق" },
      emit: h.emit,
    });

    const sent = model?.calls[0]?.messages ?? [];
    const system = sent.find((m) => SystemMessage.isInstance(m))?.text ?? "";
    expect(system).toContain(CARDS_RULE.trim());
    // KB text never goes into the system prompt (CLAUDE.md §9).
    expect(system).not.toContain("12,500");
    const human = sent.find((m) => HumanMessage.isInstance(m))?.text ?? "";
    expect(human).toContain(`card: ${code}`);
    expect(human).toContain(`card: ${cardCode(router.documentId as string)}`);
    expect(human).not.toContain(`card: ${cardCode(faq.documentId as string)}`);

    expect(result.messages).toEqual(["الدبلومة المناسبة ليك هي إدارة المرافق المعتمدة.\nمدتها ثمانية أسابيع."]);
    const message = h.events.find((e) => e.type === "message");
    expect(message).toMatchObject({ cards: [pageCard(course.documentId as string, coursePage as never)] });
    expect(message).toMatchObject({ droppedCards: ["zzzzzz"] });
    const streamed = h.events.find((e) => e.type === "cards");
    expect(streamed).toMatchObject({ cards: [{ title: coursePage.title, source: { documentId: course.documentId } }] });
    // The reader never sees a tag.
    const tokens = h.events.flatMap((e) => (e.type === "token" ? [e.text] : [])).join("");
    expect(tokens).not.toContain("[[card");
    // Streamed before the message that completes the step.
    expect(h.events.findIndex((e) => e.type === "cards")).toBeLessThan(h.events.findIndex((e) => e.type === "message"));
  });

  test("cardPrices false on the knowledge entry: the streamed and stored card has no price (ADR-122)", async () => {
    const h = harness({ hits: [course] });
    h.models.get("test-main")?.respond(new AIMessage(`إدارة المرافق المعتمدة تناسبك.\n[[card:${code}]]`));
    const base = auto();
    const noPrices = { ...base, knowledge: base.knowledge.map((k) => ({ ...k, cardPrices: false })) };
    await runTurn({
      spec: noPrices,
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_cards_noprice",
      input: { kind: "message", text: "عايز كورس إدارة مرافق" },
      emit: h.emit,
    });
    const message = h.events.find((e) => e.type === "message");
    expect(message).toMatchObject({ cards: [{ title: coursePage.title, subtitle: "2027-01-15" }] });
    expect(JSON.stringify(h.events.filter((e) => e.type === "cards" || e.type === "message"))).not.toContain("12,500");
  });

  test("a code from an earlier turn's history shows nothing unless this turn found the page again", async () => {
    const h = harness({ hits: [faq] });
    h.models.get("test-main")?.respond(new AIMessage(`الدفع بالتقسيط متاح.\n[[card:${code}]]`));
    await runTurn({
      spec: auto(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_cards_2",
      input: { kind: "message", text: "فيه تقسيط؟" },
      emit: h.emit,
    });
    const message = h.events.find((e) => e.type === "message");
    expect(message).toMatchObject({ text: "الدفع بالتقسيط متاح." });
    expect(message && "cards" in message ? message.cards : undefined).toBeUndefined();
    expect(h.events.some((e) => e.type === "cards")).toBe(false);
  });

  test("cards off: no rule, no codes, and a tag the model writes anyway is removed without a card", async () => {
    const h = harness({ hits: [course] });
    const model = h.models.get("test-main");
    model?.respond(new AIMessage(`إدارة المرافق ثمانية أسابيع.\n[[card:${code}]]`));
    await runTurn({
      spec: auto(false),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_cards_3",
      input: { kind: "message", text: "مدة إدارة المرافق؟" },
      emit: h.emit,
    });
    const sent = model?.calls[0]?.messages ?? [];
    expect(sent.find((m) => SystemMessage.isInstance(m))?.text ?? "").not.toContain("Page cards");
    expect(sent.find((m) => HumanMessage.isInstance(m))?.text ?? "").not.toContain("card:");
    const message = h.events.find((e) => e.type === "message");
    expect(message).toMatchObject({ text: "إدارة المرافق ثمانية أسابيع." });
    expect(message && "cards" in message ? message.cards : undefined).toBeUndefined();
  });
});
