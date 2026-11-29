import { RTL_FIXTURES } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { type MdBlock, type MdInline, parseMarkdown } from "../src/conversation/parse-markdown";
import { motionTokens, typing } from "../src/motion";

/**
 * Bot text is markdown (message.ts `format`). It is parsed into a small tree and rendered as React
 * elements; nothing is ever passed to dangerouslySetInnerHTML (CLAUDE.md §6), so markup in the text
 * stays text.
 */
describe("parseMarkdown tables", () => {
  test("a pipe table with a separator row becomes a table; cells keep inline markdown, Arabic and English", () => {
    const md =
      "أعلى البوستات:\n\n| البوست | المنصة | التفاعلات |\n|---|---|---:|\n| [CFM](https://www.facebook.com/reel/1) | Facebook | **1,615** |\n| عروض الجمعة | Instagram | 150 |";
    const blocks = parseMarkdown(md);
    expect(blocks[0]).toEqual({ t: "p", c: [{ t: "text", v: "أعلى البوستات:" }] });
    expect(blocks[1]).toEqual({
      t: "table",
      head: [[{ t: "text", v: "البوست" }], [{ t: "text", v: "المنصة" }], [{ t: "text", v: "التفاعلات" }]],
      align: [null, null, "right"],
      rows: [
        [
          [{ t: "link", href: "https://www.facebook.com/reel/1", c: [{ t: "text", v: "CFM" }] }],
          [{ t: "text", v: "Facebook" }],
          [{ t: "strong", c: [{ t: "text", v: "1,615" }] }],
        ],
        [[{ t: "text", v: "عروض الجمعة" }], [{ t: "text", v: "Instagram" }], [{ t: "text", v: "150" }]],
      ],
    });
  });

  test("a table right after a line of text, in the same paragraph, is still a table", () => {
    const blocks = parseMarkdown("دي النتايج:\n| a | b |\n|:-:|:--|\n| 1 | 2 |");
    expect(blocks.map((b) => b.t)).toEqual(["p", "table"]);
    expect(blocks[1]).toMatchObject({ align: ["center", "left"] });
  });

  test("short rows are padded and extra cells dropped, so every row has the header's width", () => {
    const [table] = parseMarkdown("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |");
    expect(table).toMatchObject({
      rows: [
        [[{ v: "1" }], []],
        [[{ v: "1" }], [{ v: "2" }]],
      ],
    });
  });

  test("pipes without a separator row stay text, as written", () => {
    expect(parseMarkdown("| not | a table |")).toEqual([{ t: "p", c: [{ t: "text", v: "| not | a table |" }] }]);
  });
});

describe("parseMarkdown", () => {
  test("paragraphs, line breaks, bold, italic and code", () => {
    expect(parseMarkdown("أهلاً **منى**،\nطلبك `ORD-1` *اتشحن*.\n\nسطر تاني")).toEqual([
      {
        t: "p",
        c: [
          { t: "text", v: "أهلاً " },
          { t: "strong", c: [{ t: "text", v: "منى" }] },
          { t: "text", v: "،" },
          { t: "br" },
          { t: "text", v: "طلبك " },
          { t: "code", v: "ORD-1" },
          { t: "text", v: " " },
          { t: "em", c: [{ t: "text", v: "اتشحن" }] },
          { t: "text", v: "." },
        ],
      },
      { t: "p", c: [{ t: "text", v: "سطر تاني" }] },
    ]);
  });

  test("lists, bulleted and numbered", () => {
    expect(parseMarkdown("- واحد\n- two\n\n1. أول\n2. second")).toEqual([
      { t: "ul", items: [[{ t: "text", v: "واحد" }], [{ t: "text", v: "two" }]] },
      { t: "ol", items: [[{ t: "text", v: "أول" }], [{ t: "text", v: "second" }]] },
    ]);
  });

  test("links only for http, https, mailto and tel; bare URLs become links", () => {
    expect(
      parseMarkdown("[تتبع](https://track.example.com/1) [x](javascript:alert(1)) https://a.example/b?lang=ar"),
    ).toEqual([
      {
        t: "p",
        c: [
          { t: "link", href: "https://track.example.com/1", c: [{ t: "text", v: "تتبع" }] },
          { t: "text", v: " [x](javascript:alert(1)) " },
          { t: "link", href: "https://a.example/b?lang=ar", c: [{ t: "text", v: "https://a.example/b?lang=ar" }] },
        ],
      },
    ]);
  });

  test("HTML stays text", () => {
    expect(parseMarkdown('<img src=x onerror="alert(1)"> مرحبا')).toEqual([
      { t: "p", c: [{ t: "text", v: '<img src=x onerror="alert(1)"> مرحبا' }] },
    ]);
  });

  test("an unclosed marker is kept as text", () => {
    expect(parseMarkdown("سعر **خاص")).toEqual([{ t: "p", c: [{ t: "text", v: "سعر **خاص" }] }]);
  });

  test.each(RTL_FIXTURES.map((f) => [f.id, f.text] as const))("RTL fixture %s keeps every character", (_id, text) => {
    const inline = (nodes: readonly MdInline[]): string =>
      nodes.map((n) => ("v" in n ? n.v : "c" in n ? inline(n.c) : "\n")).join("");
    const flat = (blocks: readonly MdBlock[]) =>
      blocks.map((b) => (b.t === "p" ? inline(b.c) : b.t === "table" ? "" : b.items.map(inline).join(""))).join("");
    expect(flat(parseMarkdown(text))).toBe(text);
  });
});

describe("typing motion tokens (§5.3)", () => {
  test("three dots loop every 1.2 s after 300 ms; static when motion is reduced", () => {
    expect(typing).toEqual({ loop: 1.2, appearAfter: 0.3 });
    expect(motionTokens(false).typing).toEqual({ loop: 1.2, appearAfter: 0.3 });
    expect(motionTokens(true).typing).toEqual({ loop: null, appearAfter: 0.3 });
  });
});
