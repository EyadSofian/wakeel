import { BOT_MESSAGE_TYPES, type Json } from "@wakeel/contracts";
import { PROTOCOL_MARK } from "./types";

/**
 * Line-level syntax of protocol v1 (architecture §6.2). Nothing here knows about the node; the
 * validator decides whether a well-formed directive is allowed.
 */

export const KEYWORDS = ["say", "run", "exit", "end"] as const;
export type Keyword = (typeof KEYWORDS)[number];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MARK = escapeRegExp(PROTOCOL_MARK);
const KEYWORD = `(${KEYWORDS.join("|")})`;

/** A whole directive line: marker at column 0, a keyword, then nothing or whitespace and arguments. */
const DIRECTIVE = new RegExp(`^${MARK}${KEYWORD}(?:[ \\t]+(.*))?$`);

/**
 * The start of a line that is certainly a directive even before the line is complete: the keyword
 * is followed by a separator, so it cannot grow into another word (`:::end` might become `:::ending`).
 */
const DIRECTIVE_PREFIX = new RegExp(`^${MARK}${KEYWORD}[ \\t]`);

/** A directive written after spaces or bidi marks. Bidi controls are invisible, so they are skipped. */
const LEADING_NOISE = /^[\s‎‏؜‪-‮⁦-⁩﻿]+/;
const DIRECTIVE_ANYWHERE = new RegExp(`^${MARK}${KEYWORD}(?:[ \\t]|$)`);

/**
 * `:::choice {…}`: a message type written where `:::say choice {…}` belongs (ADR-069). The fast model
 * wrote it this way in production; it is read as the say it plainly means.
 */
const SAY_SHORTHAND = new RegExp(`^${MARK}(${BOT_MESSAGE_TYPES.join("|")})(?:(?=\\{)|[ \\t]+|$)(.*)$`);

/**
 * A directive written at the end of a line of text instead of on its own line (ADR-069): "Which one?:::choice
 * {…}". The marker must be followed by a keyword or a message type that ends there, so ":::sayonara" and
 * a ratio such as "1:::2" stay text.
 */
const GLUED = new RegExp(
  `^(.*?)(${MARK}(?:${KEYWORDS.join("|")}|${BOT_MESSAGE_TYPES.join("|")})(?![\\p{L}\\p{N}_]).*)$`,
  "u",
);

export type LineKind =
  /** `shorthand`: written as `:::choice` for `:::say choice` (ADR-069). */
  | { kind: "directive"; keyword: Keyword; args: string; shorthand?: true }
  /** Starts with the marker at column 0 but is not one of the four directives. */
  | { kind: "unknown_directive" }
  /** Looks like a directive but something precedes the marker. */
  | { kind: "misplaced_directive" }
  | { kind: "text" };

/** Classifies one complete line (without its line ending). */
export function classifyLine(line: string): LineKind {
  if (line.startsWith(PROTOCOL_MARK)) {
    const m = DIRECTIVE.exec(line.trimEnd());
    if (m) return { kind: "directive", keyword: m[1] as Keyword, args: (m[2] ?? "").trim() };
    const short = SAY_SHORTHAND.exec(line.trimEnd());
    if (short)
      return { kind: "directive", keyword: "say", args: `${short[1]} ${short[2] ?? ""}`.trim(), shorthand: true };
    return { kind: "unknown_directive" };
  }
  const stripped = line.replace(LEADING_NOISE, "");
  if (stripped !== line && DIRECTIVE_ANYWHERE.test(stripped)) return { kind: "misplaced_directive" };
  return { kind: "text" };
}

/**
 * Splits a line of text that ends in a directive (ADR-069) into the text and the directive line. Undefined
 * when the line starts with the marker (a directive, whose JSON may itself contain ":::"), when nothing
 * but spaces or bidi marks precede the marker (still `misplaced_directive`), and when what follows the
 * marker is not a directive.
 */
export function splitGlued(line: string): { text: string; directive: string } | undefined {
  if (line.startsWith(PROTOCOL_MARK)) return undefined;
  const m = GLUED.exec(line);
  if (!m) return undefined;
  const text = (m[1] as string).trimEnd();
  const directive = m[2] as string;
  if (text.replace(LEADING_NOISE, "") === "") return undefined;
  if (classifyLine(directive).kind !== "directive") return undefined;
  return { text, directive };
}

/**
 * Text still being written, without a directive that may be starting at its end (ADR-069): from a
 * marker on, or a trailing ":" or "::" that may grow into one. Those would flash as raw syntax.
 */
export function withoutGluedTail(partialLine: string): string {
  const at = partialLine.indexOf(PROTOCOL_MARK);
  const cut = at === -1 ? partialLine : partialLine.slice(0, at);
  return cut.replace(/:{1,2}$/, "");
}

/** Ends with a question mark, Arabic or Latin, ignoring closing emphasis and spaces. */
export const endsWithQuestion = (text: string): boolean => /[?؟][\s*_)»"']*$/.test(text);

/** True when an incomplete line already reads as a directive, so the block before it is complete. */
export function startsDirective(partialLine: string): boolean {
  return DIRECTIVE_PREFIX.test(partialLine);
}

/** Splits `"<word> <rest>"` into the word and the trimmed rest. */
export function splitWord(args: string): { word: string; rest: string } {
  const m = /^(\S+)(?:\s+(.*))?$/.exec(args);
  return m ? { word: m[1] as string, rest: (m[2] ?? "").trim() } : { word: "", rest: "" };
}

/** Body text as the model meant it: no blank lines around it and no trailing whitespace. */
export function bodyText(lines: readonly string[]): string {
  let first = 0;
  while (first < lines.length && (lines[first] as string).trim() === "") first++;
  return lines.slice(first).join("\n").trimEnd();
}

/** `JSON.parse` that reports failure as a value instead of throwing. It parses data; it never runs code. */
export function parseJson(text: string): { ok: true; value: Json } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as Json };
  } catch {
    return { ok: false };
  }
}

export const isPlainObject = (v: unknown): v is Record<string, Json> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
