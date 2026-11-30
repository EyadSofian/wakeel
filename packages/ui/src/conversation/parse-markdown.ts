/**
 * The markdown subset bot text may use (message.ts `format: "markdown"`): paragraphs, line breaks,
 * `#`–`###` headings,
 * `-`/`*` and `1.` lists, pipe tables, **bold**, *italic* or _italic_, `code`, [links](https://…),
 * https images ![alt](https://…) and bare URLs.
 * It parses to a small tree that `Markdown.tsx` renders as React elements, so nothing is ever set
 * as HTML (CLAUDE.md §6) and markup in the text stays text. Links are kept only for http, https,
 * mailto and tel; anything else stays as the characters that were written.
 */
export type MdInline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "br" }
  | { t: "strong"; c: MdInline[] }
  | { t: "em"; c: MdInline[] }
  | { t: "link"; href: string; c: MdInline[] }
  /** Only https images: a course picture, a post thumbnail. Anything else stays as written. */
  | { t: "img"; src: string; alt: string };

export type MdAlign = "left" | "center" | "right" | null;
export type MdBlock =
  | { t: "p"; c: MdInline[] }
  /** `#` to `###`: a title inside a long answer (a track's name, a report's section). */
  | { t: "h"; level: 1 | 2 | 3; c: MdInline[] }
  | { t: "ul"; items: MdInline[][] }
  | { t: "ol"; items: MdInline[][] }
  /** A pipe table: models write them for figures (reports, price comparisons). */
  | { t: "table"; head: MdInline[][]; align: MdAlign[]; rows: MdInline[][][] };

const BULLET = /^[-*] +/;
const HEADING = /^(#{1,3}) +(.+)$/;
const NUMBERED = /^\d{1,3}[.)] +/;
const SAFE_HREF = /^(https?:\/\/|mailto:|tel:)/i;
/** A bare URL: up to whitespace, minus trailing punctuation that usually ends a sentence. */
const BARE_URL = /^https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]،؛؟]/;

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|(\s*:?-{1,}:?\s*\|)+\s*$/;

/** Splits `| a | b |` into its trimmed cells. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function alignOf(cell: string): MdAlign {
  const left = cell.startsWith(":"),
    right = cell.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : null;
}

/** A table starting at `lines[at]`: a header row, a separator row, then rows. Undefined if not one. */
function table(lines: string[], at: number): { block: MdBlock; end: number } | undefined {
  const header = lines[at],
    separator = lines[at + 1];
  if (!header || !separator || !TABLE_ROW.test(header) || !TABLE_SEPARATOR.test(separator)) return undefined;
  const head = cells(header);
  let end = at + 2;
  const rows: MdInline[][][] = [];
  while (end < lines.length && TABLE_ROW.test(lines[end] as string)) {
    const row = cells(lines[end] as string);
    rows.push(head.map((_, i) => (row[i] === undefined ? [] : inline(row[i] as string))));
    end++;
  }
  return {
    block: {
      t: "table",
      head: head.map((c) => inline(c)),
      align: cells(separator).map(alignOf).slice(0, head.length),
      rows,
    },
    end,
  };
}

/**
 * Text the model is still writing (ADR-062), without a half-written table row or image at its end:
 * those would flash as raw pipes and URLs until the line completes.
 */
export function settledText(text: string): string {
  const lines = text.split("\n");
  const last = lines.at(-1) ?? "";
  if (/^\s*\|/.test(last) && !/\|\s*$/.test(last)) lines.pop();
  return lines
    .join("\n")
    .replace(/\s*!\[[^\]\n]*(\]\([^)\s]*)?$/, "")
    .trimEnd();
}

export function parseMarkdown(text: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  for (const chunk of text.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = chunk.split("\n");
    const start = lines.findIndex((_, i) => table(lines, i) !== undefined);
    if (start !== -1) {
      // Text before the table, the table, then whatever follows it in the same chunk.
      if (start > 0) blocks.push(...parseMarkdown(lines.slice(0, start).join("\n")));
      const found = table(lines, start) as { block: MdBlock; end: number };
      blocks.push(found.block);
      if (found.end < lines.length) blocks.push(...parseMarkdown(lines.slice(found.end).join("\n")));
      continue;
    }
    if (chunk.length > 0) blocks.push(...runs(lines));
  }
  return blocks;
}

/**
 * The lines of one chunk as runs: a heading line, consecutive bullets, consecutive numbered items,
 * and the text between them. Models start a list on the line right after a label ("**What you
 * learn?**\n- …") without a blank line, so a list may interrupt text, as in CommonMark.
 */
function runs(lines: string[]): MdBlock[] {
  const out: MdBlock[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.length > 0) out.push({ t: "p", c: inline(text.join("\n")) });
    text = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      out.push({ t: "h", level: (heading[1] as string).length as 1 | 2 | 3, c: inline((heading[2] as string).trim()) });
      continue;
    }
    const kind = BULLET.test(line) ? "ul" : NUMBERED.test(line) ? "ol" : undefined;
    if (!kind) {
      text.push(line);
      continue;
    }
    flush();
    const marker = kind === "ul" ? BULLET : NUMBERED;
    const items: MdInline[][] = [];
    while (i < lines.length && marker.test(lines[i] as string)) {
      items.push(inline((lines[i] as string).replace(marker, "")));
      i++;
    }
    i--;
    out.push({ t: kind, items });
  }
  flush();
  return out;
}

function inline(source: string): MdInline[] {
  const out: MdInline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", v: text });
    text = "";
  };
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    const ch = source[i] as string;
    if (ch === "\n") {
      flush();
      out.push({ t: "br" });
      i += 1;
      continue;
    }
    if (ch === "`") {
      const end = source.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", v: source.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (rest.startsWith("**")) {
      const end = source.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: "strong", c: inline(source.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && source[i + 1] !== ch && source[i + 1] !== " ") {
      const end = source.indexOf(ch, i + 1);
      if (end > i + 1 && source[end - 1] !== " ") {
        flush();
        out.push({ t: "em", c: inline(source.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "!" && source[i + 1] === "[") {
      const image = /^!\[([^\]\n]*)\]\((https:\/\/[^)\s]+)\)/.exec(rest);
      if (image) {
        flush();
        out.push({ t: "img", src: image[2] as string, alt: image[1] as string });
        i += image[0].length;
        continue;
      }
    }
    if (ch === "[") {
      const link = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(rest);
      if (link && SAFE_HREF.test(link[2] as string)) {
        flush();
        out.push({ t: "link", href: link[2] as string, c: inline(link[1] as string) });
        i += link[0].length;
        continue;
      }
      if (link) {
        // An unsafe scheme: keep the whole thing as written, so no part of it becomes a link.
        text += link[0];
        i += link[0].length;
        continue;
      }
    }
    if (ch === "h") {
      const url = BARE_URL.exec(rest);
      if (url) {
        flush();
        out.push({ t: "link", href: url[0], c: [{ t: "text", v: url[0] }] });
        i += url[0].length;
        continue;
      }
    }
    text += ch;
    i += 1;
  }
  flush();
  return out;
}
