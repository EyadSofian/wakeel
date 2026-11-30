import { RTL_FIXTURES } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { type MdBlock, type MdInline, parseMarkdown, settledText } from "../src/conversation/parse-markdown";
import { motionTokens, typing } from "../src/motion";

/**
 * Bot text is markdown (message.ts `format`). It is parsed into a small tree and rendered as React
 * elements; nothing is ever passed to dangerouslySetInnerHTML (CLAUDE.md §6), so markup in the text
 * stays text.
 */
describe("settledText (text still being written, ADR-062)", () => {
  test.each([
    ["| a | b |\n|---|---|\n| 1 | 2 |\n| ![](https://x.te", "| a | b |\n|---|---|\n| 1 | 2 |"],
    ["شوف الصورة ![كورس](https://engosoft.com/web/ima", "شوف الصورة"],
    ["شوف الصورة ![كور", "شوف الصورة"],
    ["كورس **Primavera** فيه 3 مستويات", "كورس **Primavera** فيه 3 مستويات"],
    ["| a | b |\n|---|---|\n| 1 | 2 |", "| a | b |\n|---|---|\n| 1 | 2 |"],
  ])("%j shows as %j", (partial, shown) => {
    expect(settledText(partial)).toBe(shown);
  });
});

describe("parseMarkdown images", () => {
  test("an https image becomes an image node; its alt text is kept", () => {
    expect(parseMarkdown("![كورس بريمافيرا](https://engosoft.com/web/image/product.template/1112/image_512)")).toEqual([
      {
        t: "p",
        c: [{ t: "img", src: "https://engosoft.com/web/image/product.template/1112/image_512", alt: "كورس بريمافيرا" }],
      },
    ]);
  });

  test("an image inside a table cell works, so a table can show thumbnails", () => {
    const [table] = parseMarkdown("| صورة | الكورس |\n|---|---|\n| ![](https://x.test/a.png) | HVAC |");
    expect(table).toMatchObject({ rows: [[[{ t: "img", src: "https://x.test/a.png", alt: "" }], [{ v: "HVAC" }]]] });
  });

  test.each(["![x](http://x.test/a.png)", "![x](javascript:alert(1))", "![x](data:image/png;base64,AAAA)"])(
    "a non-https image stays text: %s",
    (md) => {
      expect(parseMarkdown(md)[0]).toMatchObject({ t: "p" });
      expect(JSON.stringify(parseMarkdown(md))).not.toContain('"img"');
    },
  );
});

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

  test("a list right under a line of text, with no blank line, is still a list (Majed writes them so)", () => {
    expect(parseMarkdown("**ماذا ستتمكن من فعله؟**\n- تصميم التكييف\n- تصميم الحريق\nبعدها سطر")).toEqual([
      { t: "p", c: [{ t: "strong", c: [{ t: "text", v: "ماذا ستتمكن من فعله؟" }] }] },
      { t: "ul", items: [[{ t: "text", v: "تصميم التكييف" }], [{ t: "text", v: "تصميم الحريق" }]] },
      { t: "p", c: [{ t: "text", v: "بعدها سطر" }] },
    ]);
  });

  test("headings, # to ###, become headings; more #s or no space stay text", () => {
    expect(parseMarkdown("### المسار الاحترافي\nنص\n#### لا\n#لا")).toEqual([
      { t: "h", level: 3, c: [{ t: "text", v: "المسار الاحترافي" }] },
      {
        t: "p",
        c: [{ t: "text", v: "نص" }, { t: "br" }, { t: "text", v: "#### لا" }, { t: "br" }, { t: "text", v: "#لا" }],
      },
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
      blocks
        .map((b) => (b.t === "p" || b.t === "h" ? inline(b.c) : b.t === "table" ? "" : b.items.map(inline).join("")))
        .join("");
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
