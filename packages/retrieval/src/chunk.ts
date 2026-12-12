/**
 * The structure-aware chunker (architecture §8.1 "Chunk", ADR-007 §5). Splits parsed Markdown on
 * headings, keeps tables whole (a table too big for one chunk is split by rows with its header
 * repeated), targets 350 tokens with a 500 maximum, and overlaps 15% between neighbours within a
 * section. Every chunk records its heading path; the embedded string is the path, a newline, the text.
 */

export interface Chunk {
  ordinal: number;
  headingPath: string[];
  text: string;
  tokenCount: number;
  /** "table" chunks hold one table (or a run of its rows); "text" chunks hold prose and lists. */
  kind: "text" | "table";
  /** ADR-087 §1: a model-written sentence placing the chunk in its document, when the KB opts in. */
  context?: string;
}

export interface ChunkOptions {
  targetTokens: number;
  maxTokens: number;
  overlap: number;
  /** The embedding model's token count (ADR-087 §2); the estimate when we have no tokenizer for it. */
  countTokens?: (text: string) => number;
}

type Count = (text: string) => number;

export const CHUNK_DEFAULTS: ChunkOptions = { targetTokens: 350, maxTokens: 500, overlap: 0.15 };

const ARABIC = /\p{Script=Arabic}/u;

/**
 * Token estimate without a tokenizer: the embedding models differ, and an exact count per model is
 * not worth a dependency. Arabic splits into more tokens per character than Latin text in every
 * multilingual tokenizer we use, so it is counted at 2.5 characters per token against 4 for the rest.
 * It errs high, which keeps chunks under the model's limit.
 */
export function estimateTokens(text: string): number {
  let arabic = 0;
  let other = 0;
  for (const ch of text) {
    if (/\s/u.test(ch)) continue;
    if (ARABIC.test(ch)) arabic++;
    else other++;
  }
  return Math.ceil(arabic / 2.5 + other / 4 + countWords(text) * 0.25);
}

const countWords = (s: string) => s.split(/\s+/u).filter(Boolean).length;

/**
 * The string sent to the embedding model and the lexical index for a chunk (ADR-087 §1):
 * `title › heading path`, a newline, the chunk's context sentence when the KB has one, then the text. The title is what tells ten courses' "الأسعار"
 * chunks apart; it is skipped when blank or already the first heading.
 */
export function embeddingInput(
  chunk: Pick<Chunk, "headingPath" | "text"> & { context?: string | null },
  title = "",
): string {
  const name = title.trim();
  const path = name && chunk.headingPath[0]?.trim() !== name ? [name, ...chunk.headingPath] : chunk.headingPath;
  const lines = [path.join(" › "), chunk.context?.trim() ?? "", chunk.text].filter(Boolean);
  return lines.join("\n");
}

interface Block {
  kind: "text" | "table";
  text: string;
}

interface Section {
  path: string[];
  blocks: Block[];
}

/** Splits Markdown into sections by ATX headings; each section's blocks are paragraphs or tables. */
function sections(markdown: string): Section[] {
  const out: Section[] = [];
  const path: string[] = [];
  let current: Section = { path: [], blocks: [] };
  let para: string[] = [];
  let table: string[] = [];
  let fence = false;

  const flushPara = () => {
    const t = para.join("\n").trim();
    if (t) current.blocks.push({ kind: "text", text: t });
    para = [];
  };
  const flushTable = () => {
    if (table.length) current.blocks.push({ kind: "table", text: table.join("\n") });
    table = [];
  };

  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1] && heading[2]) {
      flushPara();
      flushTable();
      if (current.blocks.length) out.push(current);
      const level = heading[1].length;
      path.length = Math.min(path.length, level - 1);
      // Missing levels (an h3 straight after an h1) leave no empty slot in the path.
      path.push(heading[2]);
      current = { path: [...path], blocks: [] };
      continue;
    }
    if (!fence && /^\s*\|.*\|\s*$/.test(line)) {
      flushPara();
      table.push(line.trim());
      continue;
    }
    flushTable();
    if (!fence && line.trim() === "") flushPara();
    else para.push(line);
  }
  flushPara();
  flushTable();
  if (current.blocks.length) out.push(current);
  return out;
}

/** Splits text that is too long by sentences, then by words when a sentence alone is too long. */
/**
 * The most characters one unbroken run of text may have in a chunk. Real words are far shorter;
 * this only cuts machine strings (hashes, encoded data) that slipped past cleaning, so a chunk can
 * never exceed what an embedding model accepts.
 */
export const MAX_WORD_CHARS = 1_000;

/** Splits runs of non-space characters longer than MAX_WORD_CHARS into pieces of that length. */
function breakLongWords(text: string): string {
  return text.replace(new RegExp(`\\S{${MAX_WORD_CHARS + 1},}`, "gu"), (run) => {
    const parts: string[] = [];
    for (let i = 0; i < run.length; i += MAX_WORD_CHARS) parts.push(run.slice(i, i + MAX_WORD_CHARS));
    return parts.join(" ");
  });
}

function splitLong(input: string, max: number, count: Count = estimateTokens): string[] {
  const text = breakLongWords(input);
  if (count(text) <= max) return [text];
  const sentences = text.match(/[^.!?؟।\n]+[.!?؟।]*\s*|\n+/gu) ?? [text];
  const parts: string[] = [];
  let buf = "";
  for (const s of sentences) {
    if (count(s) > max) {
      if (buf.trim()) parts.push(buf.trim());
      buf = "";
      let words: string[] = [];
      for (const w of s.split(/\s+/u).filter(Boolean)) {
        if (words.length && count([...words, w].join(" ")) > max) {
          parts.push(words.join(" "));
          words = [];
        }
        words.push(w);
      }
      if (words.length) buf = words.join(" ");
      continue;
    }
    if (buf && count(buf + s) > max) {
      parts.push(buf.trim());
      buf = "";
    }
    buf += s;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

/** A table over the limit becomes runs of rows, each with the header and separator repeated. */
function splitTable(input: string, max: number, count: Count = estimateTokens): string[] {
  const table = breakLongWords(input);
  if (count(table) <= max) return [table];
  const rows = table.split("\n");
  const hasHeader = rows.length > 1 && /^\|\s*:?-{3,}/.test(rows[1] ?? "");
  const head = hasHeader ? rows.slice(0, 2) : [];
  const body = hasHeader ? rows.slice(2) : rows;
  const out: string[] = [];
  let run: string[] = [];
  for (const row of body) {
    if (run.length && count([...head, ...run, row].join("\n")) > max) {
      out.push([...head, ...run].join("\n"));
      run = [];
    }
    run.push(row);
  }
  if (run.length) out.push([...head, ...run].join("\n"));
  // A single row longer than a chunk is split like prose rather than kept whole.
  return out.flatMap((part) => (count(part) > max ? splitLong(part, max, count) : [part]));
}

/** The tail of `text` worth about `tokens` tokens, cut at a word boundary. */
function tail(text: string, tokens: number, count: Count = estimateTokens): string {
  if (tokens <= 0) return "";
  const words = text.split(/\s+/u).filter(Boolean);
  const kept: string[] = [];
  for (let i = words.length - 1; i >= 0; i--) {
    const next = [words[i] as string, ...kept];
    if (count(next.join(" ")) > tokens) break;
    kept.unshift(words[i] as string);
  }
  return kept.join(" ");
}

export function chunkMarkdown(markdown: string, options: ChunkOptions = CHUNK_DEFAULTS): Chunk[] {
  const count = options.countTokens ?? estimateTokens;
  const chunks: Chunk[] = [];
  const push = (path: string[], text: string, kind: Chunk["kind"]) => {
    chunks.push({ ordinal: chunks.length, headingPath: path, text, tokenCount: count(text), kind });
  };

  for (const section of sections(markdown)) {
    let buf = "";
    let overlapFrom = "";
    const flush = () => {
      if (!buf.trim()) return;
      push(section.path, buf.trim(), "text");
      overlapFrom = buf;
      buf = "";
    };
    for (const block of section.blocks) {
      if (block.kind === "table") {
        // Tables are atomic and never share a chunk with prose (ADR-007 §5).
        flush();
        for (const part of splitTable(block.text, options.maxTokens, count)) push(section.path, part, "table");
        overlapFrom = "";
        continue;
      }
      for (const piece of splitLong(block.text, options.maxTokens, count)) {
        const joined = buf ? `${buf}\n\n${piece}` : piece;
        if (buf && count(joined) > options.targetTokens) {
          flush();
          const carry = tail(overlapFrom, Math.floor(options.targetTokens * options.overlap), count);
          const withCarry = carry ? `${carry}\n\n${piece}` : piece;
          buf = count(withCarry) <= options.maxTokens ? withCarry : piece;
        } else {
          buf = joined;
        }
      }
    }
    flush();
  }
  return chunks;
}
