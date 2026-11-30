import { chunkText, everySplit } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { PROTOCOL_MARK, type ProtocolEvent, protocolV1 } from "../../src/protocol/index";
import { CASES, type ParserCase } from "./cases";
import { CTX, codeUnits, lines, randomSplits, read } from "./helpers";

const ctxOf = (c: ParserCase) => ({ ...CTX, ...c.ctx });

describe("turn protocol v1 cases", () => {
  test("the plan's minimum of 60 cases is met", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
  });

  test.each(CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const { events, result } = read([c.input], ctxOf(c), c.finish);

    expect(result.messages).toEqual(c.says ?? []);
    expect(events.filter((e) => e.type === "say").map((e) => e.message)).toEqual(c.says ?? []);
    expect(result.issue?.code).toBe(c.issue);
    if (c.issueLine !== undefined) expect(result.issue?.line).toBe(c.issueLine);
    expect(result.recovered).toBe(c.recovered ?? false);

    if (c.issue) {
      // A reply with a protocol error neither runs code nor leaves the node.
      expect(result.run).toBeUndefined();
      expect(result.exit).toBeUndefined();
      expect(events.filter((e) => e.type === "issue")).toHaveLength(1);
      expect(result.issue?.message.length).toBeGreaterThan(0);
    } else {
      expect(result.run?.code).toBe(c.run);
      expect(result.exit).toEqual(c.exit);
      expect(events.some((e) => e.type === "issue")).toBe(false);
    }
  });

  test.each(CASES.map((c) => [c.name, c] as const))("same outcome at every chunk boundary: %s", (_name, c) => {
    const ctx = ctxOf(c);
    const whole = read([c.input], ctx, c.finish);
    const chunkings: string[][] = [
      chunkText(c.input, 1),
      chunkText(c.input, 3),
      codeUnits(c.input),
      ...randomSplits(c.input, 7, 5),
    ];
    // Exhaustive two-chunk splits, except for the one very long case where sampling is enough.
    if (c.input.length < 1_000) chunkings.push(...everySplit(c.input));
    for (const chunks of chunkings) {
      const split = read(chunks, ctx, c.finish);
      expect(split.result).toEqual(whole.result);
      expect(split.events).toEqual(whole.events);
    }
  });
});

describe("streaming", () => {
  const sayEvents = (events: ProtocolEvent[]) => events.filter((e) => e.type === "say");

  test("a say is sent as soon as the next directive starts, before that line is complete", () => {
    const reader = protocolV1.createReader(CTX);
    expect(reader.push(":::say text\nFirst\n")).toEqual([]);
    expect(reader.push(":::sa")).toEqual([]);
    const events = reader.push("y ");
    expect(sayEvents(events)).toEqual([
      { type: "say", line: 1, message: { type: "text", text: "First", format: "markdown" } },
    ]);
    expect(reader.push('choice {"options":[{"label":"A","value":"a"}]}\nPick\n')).toEqual([]);
    expect(sayEvents(reader.push(":::exit listen\n"))).toHaveLength(1);
    expect(reader.end().events).toEqual([]);
  });

  test("a say is not sent while its body may still grow", () => {
    const reader = protocolV1.createReader(CTX);
    expect(reader.push(":::say text\nHel")).toEqual([]);
    expect(reader.push("lo\n")).toEqual([]);
    expect(reader.push("more text\n")).toEqual([]);
    const end = reader.end();
    expect(sayEvents(end.events)).toHaveLength(1);
    // Says only, so the reply still needs an action.
    expect(end.result.issue?.code).toBe("no_action");
  });

  test("an ambiguous partial marker does not close the say", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::say text\nHi\n");
    // `:::end` could still become `:::ending`, and `:::ru` could be anything.
    expect(reader.push(":::end")).toEqual([]);
    expect(reader.push("ing\n")).toEqual([
      { type: "issue", issue: expect.objectContaining({ code: "unknown_directive" }) },
    ]);
  });

  test(":::end without a newline at the end of the stream closes the reply", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::say text\nHi\n:::exit listen\n:::en");
    const end = reader.push("d");
    expect(end).toEqual([]);
    const { result } = reader.end();
    expect(result.explicitEnd).toBe(true);
    expect(result.exit).toEqual({ kind: "listen" });
  });

  test("the run block is only reported once the stream ends", () => {
    const reader = protocolV1.createReader(CTX);
    expect(reader.push(":::run\nreturn 1\n")).toEqual([]);
    expect(reader.end().result.run).toEqual({ code: "return 1", line: 1 });
  });

  test("nothing is emitted after the first issue", () => {
    const reader = protocolV1.createReader(CTX);
    const first = reader.push(lines(":::say text", "Hi", ":::run", "return 1", ":::run", ""));
    expect(first.map((e) => e.type)).toEqual(["say", "issue"]);
    expect(reader.push(":::say text\nMore\n:::exit listen\n")).toEqual([]);
    expect(reader.end().events).toEqual([]);
  });

  test("text after :::end is ignored even when it arrives in later chunks", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::exit listen\n:::end\n");
    expect(reader.push(":::say text\nIgnored\n")).toEqual([]);
    const { result } = reader.end("length");
    expect(result.issue).toBeUndefined();
    expect(result.messages).toEqual([]);
  });

  test("a reader cannot be used after it ended", () => {
    const reader = protocolV1.createReader(CTX);
    reader.end();
    expect(() => reader.push("x")).toThrow();
    expect(() => reader.end()).toThrow();
  });

  test("the recovered say is emitted when the stream ends", () => {
    const reader = protocolV1.createReader(CTX);
    expect(reader.push("Hello ")).toEqual([]);
    expect(reader.push("there")).toEqual([]);
    const { events, result } = reader.end();
    expect(events).toEqual([
      { type: "say", line: 1, message: { type: "text", text: "Hello there", format: "markdown" } },
    ]);
    expect(result.recovered).toBe(true);
  });

  test("a lone ::: sends the say once its line is complete (ADR-071)", () => {
    const reader = protocolV1.createReader(CTX);
    expect(reader.push(":::say text\nHi\n:::")).toEqual([]);
    expect(sayEvents(reader.push("\n"))).toEqual([
      { type: "say", line: 1, message: { type: "text", text: "Hi", format: "markdown" } },
    ]);
    expect(reader.push(':::say choice {"options":[{"label":"A","value":"a"}]}\nWhich one?\n')).toEqual([]);
    const { events, result } = reader.end();
    expect(sayEvents(events)).toHaveLength(1);
    // No exit was written; the reply ends on a choice, so it waits for the answer.
    expect(result.exit).toEqual({ kind: "listen" });
    expect(result.recovered).toBe(true);
  });

  test("issue events carry the issue and its line", () => {
    const { events } = read([lines(":::say text", "Hi", ":::exit nowhere")]);
    expect(events).toEqual([
      { type: "say", line: 1, message: { type: "text", text: "Hi", format: "markdown" } },
      { type: "issue", issue: expect.objectContaining({ code: "exit_unknown", kind: "exit_invalid", line: 3 }) },
    ]);
  });
});

describe("partial text (ADR-062)", () => {
  test("a reply with glued directives never streams the marker or the buttons JSON (ADR-069)", () => {
    const reply = [
      'تحب أعرّفك على الخيارات؟:::choice {"options":[{"label":"أعرّفني","value":"explore"}]}',
      "ما اسمك الكريم؟:::exit listen",
      "",
    ].join("\n");
    const reader = protocolV1.createReader(CTX);
    const seen: { index: number; text: string }[] = [];
    for (const ch of reply) {
      reader.push(ch);
      const p = reader.partial();
      if (p) seen.push(p);
    }
    expect(seen.length).toBeGreaterThan(0);
    for (const p of seen) {
      expect(p.text).not.toContain(":");
      expect(p.text).not.toContain("{");
    }
    // The question streams as message 0 and stays message 0 once it turns out to be the choice.
    expect(seen.filter((p) => p.text.startsWith("تحب")).every((p) => p.index === 0)).toBe(true);
    expect(seen.at(-1)).toEqual({ index: 0, text: "تحب أعرّفك على الخيارات؟" });
    const { result } = reader.end();
    expect(result.messages.map((m) => m.type)).toEqual(["choice", "text"]);
    expect(result.exit).toEqual({ kind: "listen" });
  });

  test("a statement before a glued choice streams as message 0 and the question as message 1", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push("Here are the tracks.::");
    expect(reader.partial()).toEqual({ index: 0, text: "Here are the tracks." });
    reader.push(':say choice {"options":[{"label":"A","value":"a"}]}\nWhich');
    expect(reader.partial()).toEqual({ index: 1, text: "Which" });
  });

  test("the text of the say being written grows with each chunk, Arabic and English mixed", () => {
    const reader = protocolV1.createReader(CTX);
    expect(reader.partial()).toBeUndefined();
    reader.push(":::say text\n");
    expect(reader.partial()).toEqual({ index: 0, text: "" });
    reader.push("كورس Primavera");
    expect(reader.partial()).toEqual({ index: 0, text: "كورس Primavera" });
    reader.push(" P6\nفيه 3 مستويات");
    expect(reader.partial()).toEqual({ index: 0, text: "كورس Primavera P6\nفيه 3 مستويات" });
  });

  test("the index moves to the next say once the first is complete", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::say text\nأهلاً\n:::say text\nإزيك");
    expect(reader.partial()).toEqual({ index: 1, text: "إزيك" });
  });

  test("a line that may become a directive is held back", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::say text\nHi\n:");
    expect(reader.partial()).toEqual({ index: 0, text: "Hi" });
    reader.push("::ru");
    expect(reader.partial()).toEqual({ index: 0, text: "Hi" });
  });

  test("a lone ::: never streams, and the text after it streams as the next message (ADR-071)", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::say text\nأهلاً يا باشمهندس\n::");
    expect(reader.partial()).toEqual({ index: 0, text: "أهلاً يا باشمهندس" });
    reader.push(":");
    expect(reader.partial()).toEqual({ index: 0, text: "أهلاً يا باشمهندس" });
    reader.push("\n");
    expect(reader.partial()).toBeUndefined();
    reader.push("ما اسمك الكريم؟\n");
    expect(reader.partial()).toEqual({ index: 1, text: "ما اسمك الكريم؟" });
    const { result } = reader.end();
    expect(result.messages).toHaveLength(2);
    expect(result.exit).toEqual({ kind: "listen" });
  });

  test("only message text streams: no partial for code, exits or messages without text", () => {
    const run = protocolV1.createReader(CTX);
    run.push(":::run\nconst secret = 1;\n");
    expect(run.partial()).toBeUndefined();
    const image = protocolV1.createReader(CTX);
    image.push(':::say image {"url":"https://example.com/a.png"}\n');
    expect(image.partial()).toBeUndefined();
    const exit = protocolV1.createReader(CTX);
    exit.push(":::exit listen\n");
    expect(exit.partial()).toBeUndefined();
  });

  test("a choice streams its question once the buttons line is complete, never the buttons (ADR-066)", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(':::say choice {"options":[{"label":"ميكانيكا","value":"ميكانيكا"}');
    expect(reader.partial()).toBeUndefined();
    reader.push("]}\nتشرفنا يا باشمهندس إياد. في أي");
    expect(reader.partial()).toEqual({ index: 0, text: "تشرفنا يا باشمهندس إياد. في أي" });
    reader.push(" مجال تعمل؟\n:::exit listen\n:::end");
    expect(reader.partial()).toBeUndefined();
    expect(reader.end().result.messages[0]).toMatchObject({ type: "choice" });
  });

  test("an answer written without its :::say line streams too, in a conversational node (ADR-063)", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push("**أعلى بوست:** شهادة CFM\n| البوست |");
    expect(reader.partial()).toEqual({ index: 0, text: "**أعلى بوست:** شهادة CFM\n| البوست |" });
    reader.push(" التفاعلات |\n:::exit listen\n");
    expect(reader.partial()).toBeUndefined();
    expect(reader.end().result.messages).toHaveLength(1);
  });

  test("text before a directive does not stream in a non-conversational node, nor once code starts", () => {
    const quiet = protocolV1.createReader({ ...CTX, conversational: false });
    quiet.push("Thinking about it");
    expect(quiet.partial()).toBeUndefined();
    const run = protocolV1.createReader(CTX);
    run.push("Let me check.\n:::run\nreturn 1\n");
    expect(run.partial()).toBeUndefined();
  });

  test("nothing streams after an issue or once the reader ended", () => {
    const reader = protocolV1.createReader(CTX);
    reader.push(":::say text\nHi\n:::bogus\n");
    expect(reader.partial()).toBeUndefined();
    const ended = protocolV1.createReader(CTX);
    ended.push(":::say text\nHi");
    ended.end();
    expect(ended.partial()).toBeUndefined();
  });
});

describe("protocol v1 constants", () => {
  test("the marker is defined once and the stop sequence is derived from it", () => {
    expect(PROTOCOL_MARK).toBe(":::");
    expect(protocolV1.stopSequences).toEqual([`${PROTOCOL_MARK}end`]);
    expect(protocolV1.id).toBe("directives_v1");
  });
});
