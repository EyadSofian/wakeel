import { AppError, newId } from "@wakeel/contracts";
import { RTL_FIXTURES } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { queryTokens } from "../src/arabic";
import { createSearch, reciprocalRankFusion, type SearchCandidate } from "../src/search";

const kbId = newId("kb");
const candidate = (text = "سياسة الاسترجاع خلال ١٤ يومًا", score = 1): SearchCandidate => ({
  chunkId: newId("chk"),
  documentId: newId("doc"),
  kbId,
  sourceId: newId("src"),
  language: "ar",
  title: "سياسة متجر النور",
  uri: "https://example.test/policy",
  headingPath: ["الاسترجاع"],
  text,
  score,
  meta: {},
});

describe("reciprocal rank fusion", () => {
  test("adds reciprocal ranks with k=60, deduplicates each leg, and breaks ties by id", () => {
    const a = candidate("أ"),
      b = candidate("ب"),
      c = candidate("ج");
    const fused = reciprocalRankFusion([a, b, b], [b, c]);
    expect(fused.map((r) => r.chunkId)).toEqual([b.chunkId, a.chunkId, c.chunkId]);
    expect(fused[0]?.score).toBeCloseTo(1 / 62 + 1 / 61);
    expect(reciprocalRankFusion([a], [c]).map((r) => r.chunkId)).toEqual([a.chunkId, c.chunkId].sort());
  });
});

function setup(options: { minScore?: number; otherModel?: boolean } = {}) {
  const dense = [candidate("سياسة الاسترجاع"), candidate("سياسة الدفع")];
  const lexical = [dense[1] as SearchCandidate];
  const requests: unknown[] = [];
  const spans: unknown[] = [];
  const search = createSearch({
    resolve: async (ids) =>
      ids.map((id, i) => ({
        id,
        embeddingModel: options.otherModel && i ? "other" : "embedding",
        indexVersion: 1,
        minScore: options.minScore,
      })),
    embed: async (model, query) => {
      requests.push({ model, query });
      return Array(1024).fill(0.01);
    },
    candidates: async (input) => {
      requests.push(input);
      return { dense, lexical };
    },
    rerank: async (_query, passages) =>
      passages.map((p, index) => ({ index, score: p.chunkId === dense[0]?.chunkId ? 0.2 : 0.9 })),
    trace: (span) => {
      spans.push(span);
    },
  });
  return { search, dense, requests, spans };
}

describe("architecture §8.2 pipeline", () => {
  test("reranks the fused candidates, applies the score floor and registers persistent citation labels", async () => {
    const s = setup({ minScore: 0.5 });
    const first = await s.search({ query: "إزاي أرجع الأوردر؟", kbIds: [kbId], topK: 5 });
    expect(first.passages).toHaveLength(1);
    expect(first.passages[0]).toMatchObject({ chunkId: s.dense[1]?.chunkId, score: 0.9, cite: "[[c1]]" });
    const second = await s.search({ query: "payment", kbIds: [kbId] }, first.citations);
    expect(second.passages[0]?.cite).toBe("[[c2]]");
    expect(second.citations.sources["c1"]?.chunkId).toBe(s.dense[1]?.chunkId);
    expect(s.spans.at(-1)).toMatchObject({
      returned: 1,
      dense: expect.any(Array),
      lexical: expect.any(Array),
      fused: expect.any(Array),
      reranked: expect.any(Array),
    });
  });

  test.each(RTL_FIXTURES)(
    "uses the shared query normalization for $id while embedding original text",
    async (fixture) => {
      const s = setup();
      await s.search({ query: fixture.text, kbIds: [kbId] });
      expect(s.requests[0]).toEqual({ model: "embedding", query: fixture.text });
      expect(s.requests[1]).toMatchObject({ tokens: queryTokens(fixture.text) });
    },
  );

  test("rejects mixed embedding spaces before any model call", async () => {
    const s = setup({ otherModel: true });
    await expect(s.search({ query: "رجوع", kbIds: [kbId, newId("kb")] })).rejects.toMatchObject({
      code: "validation_failed",
    });
    expect(s.requests).toHaveLength(0);
  });

  test("never returns a candidate outside the requested knowledge bases", async () => {
    const foreign = candidate();
    foreign.kbId = newId("kb");
    const search = createSearch({
      resolve: async () => [{ id: kbId, embeddingModel: "embedding", indexVersion: 1 }],
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [foreign], lexical: [] }),
      rerank: async () => [{ index: 0, score: 1 }],
    });
    const result = await search({ query: "policy", kbIds: [kbId] });
    expect(result.passages).toEqual([]);
  });

  test("model failures are visible; dense results are never substituted for a failed reranker", async () => {
    const p = candidate();
    const search = createSearch({
      resolve: async () => [{ id: kbId, embeddingModel: "embedding", indexVersion: 1 }],
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [p], lexical: [] }),
      rerank: async () => {
        throw new Error("reranker offline");
      },
    });
    await expect(search({ query: "policy", kbIds: [kbId] })).rejects.toThrow("reranker offline");
  });

  test("a passage carries its page metadata; a stored page that no longer parses is dropped (ADR-093 §2)", async () => {
    const page = {
      url: "https://example.test/policy",
      title: "سياسة الاسترجاع",
      image: "https://cdn.example.test/p.jpg",
    };
    const good = { ...candidate("سياسة الاسترجاع"), page } as unknown as SearchCandidate;
    const bad = { ...candidate("سياسة الدفع"), page: { image: "javascript:alert(1)" } } as unknown as SearchCandidate;
    const search = createSearch({
      resolve: async () => [{ id: kbId, embeddingModel: "embedding", indexVersion: 1 }],
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [good, bad], lexical: [] }),
      rerank: async (_q, list) => list.map((_, index) => ({ index, score: 1 - index / 10 })),
    });
    const result = await search({ query: "سياسة", kbIds: [kbId] });
    expect(result.passages[0]?.page).toEqual({ ...page, kind: "page" });
    expect(result.passages[1]?.page).toBeUndefined();
  });

  test("filters survive the request boundary unchanged", async () => {
    const s = setup();
    const filters = { documentIds: [newId("doc")], sourceIds: [newId("src")], languages: ["ar"] };
    await s.search({ query: "سياسة", kbIds: [kbId], filters });
    expect(s.requests[1]).toMatchObject({ filters });
  });
});

describe("retrieval boundary failures", () => {
  const request = { query: "وين ألقى سياسة refund؟", kbIds: [kbId] };
  const p = candidate();
  const base = {
    resolve: async () => [{ id: kbId, embeddingModel: "embedding", indexVersion: 1 }],
    embed: async () => Array(1024).fill(0.01),
    candidates: async () => ({ dense: [p], lexical: [] }),
    rerank: async () => [{ index: 0, score: 1 }],
  };
  test("missing KB ownership is rejected before a vector is requested", async () => {
    await expect(createSearch({ ...base, resolve: async () => [] })(request)).rejects.toMatchObject({
      code: "not_found",
    });
  });
  test("a KB without an embedding model fails visibly", async () => {
    await expect(
      createSearch({ ...base, resolve: async () => [{ id: kbId, embeddingModel: "", indexVersion: 1 }] })(request),
    ).rejects.toMatchObject({ code: "model_not_configured" });
  });
  test.each([
    [{ index: -1, score: 1 }],
    [{ index: 0.5, score: 1 }],
    [{ index: 0, score: Number.NaN }],
    [
      { index: 0, score: 1 },
      { index: 0, score: 0.5 },
    ],
    [],
  ])("refuses an incomplete or invalid reranker response %#", async (...rows) => {
    await expect(createSearch({ ...base, rerank: async () => rows })(request)).rejects.toMatchObject({
      code: "model_unavailable",
    });
  });
});

/**
 * Two searches from one `Promise.all` used to run one after the other (the service serialized whole
 * searches to keep citation labels unique), so comparing two courses cost two full searches. With a
 * ledger the labels are taken in one synchronous step at the end, and the searches overlap.
 */
describe("concurrent searches with a citation ledger", () => {
  test("they overlap, and their labels never collide", async () => {
    let releaseRerank: () => void = () => {};
    const gate = new Promise<void>((r) => {
      releaseRerank = r;
    });
    let inRerank = 0;
    let maxInRerank = 0;
    const search = createSearch({
      resolve: async (ids) => ids.map((id) => ({ id, embeddingModel: "embedding", indexVersion: 1 })),
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [candidate("دورة Revit"), candidate("دورة AutoCAD")], lexical: [] }),
      rerank: async (_q, passages) => {
        inRerank++;
        maxInRerank = Math.max(maxInRerank, inRerank);
        await gate;
        inRerank--;
        return passages.map((_, index) => ({ index, score: 1 - index / 10 }));
      },
    });
    let ledger: import("@wakeel/contracts").SearchCitations | undefined;
    const book = { current: () => ledger, update: (next: NonNullable<typeof ledger>) => (ledger = next) };
    const both = Promise.all([
      search({ query: "Revit", kbIds: [kbId] }, book),
      search({ query: "AutoCAD", kbIds: [kbId] }, book),
    ]);
    await new Promise((r) => setTimeout(r, 0));
    expect(maxInRerank).toBe(2);
    releaseRerank();
    const [a, b] = await both;
    const labels = [...a.passages, ...b.passages].map((p) => p.cite);
    expect(new Set(labels).size).toBe(labels.length);
    expect(Object.keys(ledger?.sources ?? {})).toHaveLength(labels.length);
    expect(ledger?.next).toBe(labels.length + 1);
  });

  test("plain citations still work as before", async () => {
    const s = setup();
    const first = await s.search({ query: "سياسة", kbIds: [kbId] });
    const second = await s.search({ query: "payment", kbIds: [kbId] }, first.citations);
    expect(second.passages[0]?.cite).not.toBe(first.passages[0]?.cite);
  });
});

describe("a reranker that fails or is too slow", () => {
  function failing(rerank: () => Promise<{ index: number; score: number }[]>) {
    const dense = [candidate("مقدمة في تصميم الكهرباء"), candidate("أساسيات التصميم الكهربائي باستخدام AutoCAD")];
    const lexical = [dense[1] as SearchCandidate];
    const spans: Record<string, unknown>[] = [];
    const search = createSearch({
      resolve: async (ids) => ids.map((id) => ({ id, embeddingModel: "embedding", indexVersion: 1, minScore: 0.5 })),
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense, lexical }),
      rerank,
      trace: (span) => {
        spans.push(span as unknown as Record<string, unknown>);
      },
    });
    return { search, dense, spans };
  }

  test("does not fail the search: it returns the fused order, without the reranker's score floor", async () => {
    // 30 Nov: the CPU reranker timed out, the whole search failed and the customer got no answer.
    const s = failing(async () => {
      throw new AppError("model_unavailable", { model: "bge-reranker-v2-m3" });
    });
    const result = await s.search({ query: "مهندس كهرباء حديث التخرج أبدأ بإيه", kbIds: [kbId], topK: 5 });
    expect(result.passages.map((p) => p.chunkId)).toEqual([s.dense[1]?.chunkId, s.dense[0]?.chunkId]);
    expect(result.passages[0]?.cite).toBe("[[c1]]");
  });

  test("says so in the trace", async () => {
    const s = failing(async () => {
      throw new AppError("model_unavailable", { model: "bge-reranker-v2-m3" });
    });
    await s.search({ query: "كورس كهرباء", kbIds: [kbId] });
    expect(s.spans.at(-1)).toMatchObject({ returned: 2, reranked: [], rerankError: "model_unavailable" });
  });

  test("other errors still fail the search", async () => {
    const s = failing(async () => {
      throw new Error("bug");
    });
    await expect(s.search({ query: "كورس كهرباء", kbIds: [kbId] })).rejects.toThrow("bug");
  });
});

describe("ADR-087 §1 neighbour expansion", () => {
  const documentId = newId("doc");
  const sourceId = newId("src");
  const chunk = (ordinal: number, text: string, headingPath = ["ريفيت إنشائي"]): SearchCandidate => ({
    chunkId: newId("chk"),
    documentId,
    kbId,
    sourceId,
    language: "ar",
    title: "ريفيت إنشائي (Revit Structure)",
    uri: "https://example.test/revit",
    headingPath,
    text,
    score: 0,
    meta: {},
    ordinal,
  });
  // The chunker carries the previous chunk's last words into the next one (15 % overlap).
  const c0 = chunk(0, "كورس ريفيت إنشائي للمهندسين المدنيين مدته ستة أسابيع");
  const c1 = chunk(1, "مدته ستة أسابيع\n\nالسعر ٥٠٠٠ جنيه. التقسيط على ثلاثة شهور");
  const c2 = chunk(2, "التقسيط على ثلاثة شهور\n\nالدفعة الأولى ٢٠٠٠ جنيه");
  const other = chunk(3, "كورس أوتوكاد مدني", ["أوتوكاد"]);
  const all = [c0, c1, c2, other];

  function expanding(selected: SearchCandidate[]) {
    const asked: unknown[] = [];
    const search = createSearch({
      resolve: async (ids) => ids.map((id) => ({ id, embeddingModel: "embedding", indexVersion: 1 })),
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: selected, lexical: [] }),
      rerank: async (_q, passages) => passages.map((_, index) => ({ index, score: 1 - index / 10 })),
      neighbours: async (refs) => {
        asked.push(refs);
        return all.filter((c) =>
          refs.some((r) => r.documentId === c.documentId && Math.abs((c.ordinal ?? -9) - r.ordinal) === 1),
        );
      },
    });
    return { search, asked };
  }

  test("is off unless asked, so the card engine's passages do not change", async () => {
    const s = expanding([c1]);
    const { passages } = await s.search({ query: "بكام", kbIds: [kbId] });
    expect(passages[0]?.text).toBe(c1.text);
    expect(s.asked).toEqual([]);
  });

  test("joins the chunks before and after in the same section, once, without the repeated overlap", async () => {
    const s = expanding([c1]);
    const { passages, citations } = await s.search({ query: "بكام", kbIds: [kbId], expand: "neighbours" });
    expect(s.asked).toHaveLength(1);
    expect(passages).toHaveLength(1);
    const text = passages[0]?.text ?? "";
    expect(text.startsWith("كورس ريفيت إنشائي")).toBe(true);
    expect(text).toContain("الدفعة الأولى ٢٠٠٠ جنيه");
    expect(text.split("مدته ستة أسابيع")).toHaveLength(2);
    expect(text.split("التقسيط على ثلاثة شهور")).toHaveLength(2);
    // The citation stays on the matched chunk; the trace can see what was added.
    expect(passages[0]?.chunkId).toBe(c1.chunkId);
    expect(citations.sources["c1"]?.chunkId).toBe(c1.chunkId);
    expect(passages[0]?.meta["expandedFrom"]).toEqual([c0.chunkId, c2.chunkId]);
  });

  test("never crosses into another section", async () => {
    const s = expanding([c2]);
    const { passages } = await s.search({ query: "الدفعة", kbIds: [kbId], expand: "neighbours" });
    expect(passages[0]?.text).not.toContain("أوتوكاد");
    expect(passages[0]?.meta["expandedFrom"]).toEqual([c1.chunkId]);
  });

  test("a chunk already inside an earlier passage does not take a second slot", async () => {
    const s = expanding([c1, c2, other]);
    const { passages } = await s.search({ query: "ريفيت", kbIds: [kbId], topK: 2, expand: "neighbours" });
    expect(passages.map((p) => p.chunkId)).toEqual([c1.chunkId, other.chunkId]);
  });

  test("keeps the matched chunk whole and trims neighbours to the passage budget", async () => {
    const long = (n: number) => Array.from({ length: n }, (_, i) => `كلمة${i}`).join(" ");
    const big0 = { ...c0, text: long(2000) };
    const s = createSearch({
      resolve: async (ids) => ids.map((id) => ({ id, embeddingModel: "embedding", indexVersion: 1 })),
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [c1], lexical: [] }),
      rerank: async (_q, passages) => passages.map((_, index) => ({ index, score: 1 })),
      neighbours: async () => [big0, c2],
    });
    const { passages } = await s({ query: "بكام", kbIds: [kbId], expand: "neighbours" });
    const text = passages[0]?.text ?? "";
    expect(text).toContain(c1.text.split("\n\n")[1] as string);
    expect(text).toContain("الدفعة الأولى");
    expect(text).not.toContain("كلمة0 ");
    expect(text).toContain("كلمة1999");
    expect(text.length).toBeLessThan(big0.text.length);
  });

  test("works with mixed-direction text from the RTL fixtures", async () => {
    const fixture = RTL_FIXTURES.find((f) => /[a-z]/i.test(f.text) && /\p{Script=Arabic}/u.test(f.text));
    const mixed = { ...c2, text: `التقسيط على ثلاثة شهور\n\n${fixture?.text ?? "Revit 2024 ريفيت"}` };
    const s = createSearch({
      resolve: async (ids) => ids.map((id) => ({ id, embeddingModel: "embedding", indexVersion: 1 })),
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [c1], lexical: [] }),
      rerank: async (_q, passages) => passages.map((_, index) => ({ index, score: 1 })),
      neighbours: async () => [mixed],
    });
    const { passages } = await s({ query: "بكام", kbIds: [kbId], expand: "neighbours" });
    expect(passages[0]?.text).toContain(fixture?.text ?? "Revit 2024 ريفيت");
  });
});

describe("neighbour expansion edges", () => {
  const documentId = newId("doc");
  const at = (ordinal: number | undefined, text: string): SearchCandidate => ({
    chunkId: newId("chk"),
    documentId,
    kbId,
    sourceId: newId("src"),
    language: "ar",
    title: "دليل",
    uri: "https://example.test/x",
    headingPath: ["قسم"],
    text,
    score: 0,
    meta: {},
    ...(ordinal === undefined ? {} : { ordinal }),
  });
  const run = (matched: SearchCandidate, neighbours: SearchCandidate[]) =>
    createSearch({
      resolve: async (ids) => ids.map((id) => ({ id, embeddingModel: "embedding", indexVersion: 1 })),
      embed: async () => Array(1024).fill(0.01),
      candidates: async () => ({ dense: [matched], lexical: [] }),
      rerank: async (_q, p) => p.map((_, index) => ({ index, score: 1 })),
      neighbours: async () => neighbours,
    })({ query: "س", kbIds: [kbId], expand: "neighbours" });
  const long = (n: number, w = "كلمة") => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");

  test("a long next chunk is kept from its start, cut at a word", async () => {
    const next = at(2, long(2000, "تالي"));
    const { passages } = await run(at(1, "المطابق"), [next]);
    const text = passages[0]?.text ?? "";
    expect(text).toContain("تالي0 ");
    expect(text).not.toContain("تالي1999");
  });

  test("a matched chunk that fills the budget alone gets no neighbours", async () => {
    const matched = at(1, long(1200));
    const { passages } = await run(matched, [at(0, "قبل"), at(2, "بعد")]);
    expect(passages[0]?.text).toBe(matched.text);
    expect(passages[0]?.meta["expandedFrom"]).toBeUndefined();
  });

  test("a candidate without a position is returned as it is", async () => {
    const lone = at(undefined, "بلا ترتيب");
    const { passages } = await run(lone, [at(0, "قبل")]);
    expect(passages[0]?.text).toBe("بلا ترتيب");
  });
});
