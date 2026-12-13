import { ERRORS, type ErrorCode } from "@wakeel/contracts/browser";
import { arabicErrorTexts } from "./catalogues";

/**
 * Errors in the session's language. The api writes every problem document in English from
 * `ERRORS` (packages/contracts), with its `{placeholders}` already filled. The Studio keeps an
 * Arabic twin of that table (messages/ar/errors.ts, typed by `ErrorCode`, so a new code without
 * Arabic fails the typecheck; it loads with the Arabic catalogue) and swaps the words here.
 *
 * The values the api filled in (a name, a limit, a request id) are read back out of the English
 * sentence with the English template, then written into the Arabic one. If the api's sentence does
 * not match its template (a code whose text was written by hand on the server), the api's words
 * are shown as they are: a correct English sentence beats an Arabic one with a hole in it.
 */

export interface ProblemText {
  title: string;
  fix: string;
}

const PLACEHOLDER = /\{(\w+)\}/g;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The values of `template`'s placeholders in `text`, or undefined when `text` was not written from
 * `template`. Exported for tests.
 */
export function readParams(template: string, text: string): Record<string, string> | undefined {
  const names: string[] = [];
  const source = template
    .split(PLACEHOLDER)
    .map((part, i) => {
      if (i % 2 === 0) return escapeRegExp(part);
      names.push(part);
      return "(.+?)";
    })
    .join("");
  const match = new RegExp(`^${source}$`, "s").exec(text);
  if (match === null) return undefined;
  return Object.fromEntries(names.map((name, i) => [name, match[i + 1] as string]));
}

function fillTemplate(template: string, params: Record<string, string>): string {
  return template.replace(PLACEHOLDER, (whole, name: string) => params[name] ?? whole);
}

function translate(english: string, arabic: string, sent: string): string {
  const params = readParams(english, sent);
  return params === undefined ? sent : fillTemplate(arabic, params);
}

/**
 * The title and fix of a problem in `locale`. English, or a code the table does not know, returns
 * what the api sent.
 */
export function localiseProblem(problem: { code: string; title: string; fix: string }, locale: string): ProblemText {
  const table = locale === "ar" ? arabicErrorTexts() : undefined;
  if (table === undefined || !(problem.code in table)) return { title: problem.title, fix: problem.fix };
  const code = problem.code as ErrorCode;
  const english = ERRORS[code];
  const arabic = table[code];
  return {
    title: translate(english.title, arabic.title, problem.title),
    fix: translate(english.fix, arabic.fix, problem.fix),
  };
}

/** A code's own sentences, unfilled, for screens that show a known error without an api reply. */
export function errorText(code: ErrorCode, locale: string): ProblemText {
  const source = (locale === "ar" ? arabicErrorTexts()?.[code] : undefined) ?? ERRORS[code];
  return { title: source.title, fix: source.fix };
}
