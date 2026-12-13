/**
 * studio-i18n (CLAUDE.md §11, docs/05-design-system.md §3). Every word the Studio shows goes
 * through the locale catalogue, so an Arabic session reads Arabic. This rule reads the TypeScript
 * syntax tree of `apps/studio/src/**\/*.tsx` and reports:
 *
 *   text       JSX text with a letter in it: `<p>Save</p>`
 *   string     a string or template literal written as a JSX child: `<p>{"Save"}</p>`
 *   attribute  a literal on a prop people read or hear: `title`, `aria-label`, `placeholder`, …
 *
 * Brand and technical names (`Wakeelk`, `JSON`, `URL`, …) are allowed on their own, because they
 * are the same in both languages. Tests and the development-only component gallery are not
 * checked. Run: node tools/lint-rules/studio-i18n.ts [root]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export type RuleId = "text" | "string" | "attribute";

export interface Finding {
  path: string;
  line: number;
  column: number;
  rule: RuleId;
  match: string;
}

/** The folder checked, relative to the repository root. */
export const SCOPE = join("apps", "studio", "src");

/** Files that are not shipped UI: tests, and the gallery that exists only in development builds. */
const SKIPPED = [/\.test\.tsx$/, /[/\\]routes[/\\]Gallery\.tsx$/];

/** Props whose value is read on screen or by a screen reader. */
export const READ_PROPS = new Set([
  "title",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-valuetext",
  "aria-roledescription",
  "placeholder",
  "alt",
  "label",
  "hint",
  "description",
  "caption",
  "subtitle",
  "heading",
  "message",
  "fix",
  "emptyLabel",
  "actionLabel",
  "confirmLabel",
  "cancelLabel",
  "tooltip",
]);

/**
 * Words that are the same in every locale: the brand, protocols and formats. A literal made only of
 * these (and punctuation or digits) is not copy.
 */
export const SAME_IN_EVERY_LOCALE = new Set([
  "Wakeelk",
  "Wakeel",
  "API",
  "JSON",
  "URL",
  "HTTP",
  "HTTPS",
  "SSE",
  "MCP",
  "CSV",
  "PDF",
  "ID",
  "OK",
  "LLM",
  "RAG",
  "KB",
  "SQL",
  "UTC",
  "ms",
  "px",
  "WhatsApp",
  "Messenger",
  "Instagram",
  "Chatwoot",
  "OpenAI",
  "Anthropic",
  "Google",
  "GitHub",
]);

const LETTER = /\p{L}/u;

/** True when the text has a letter that is not part of an allowed brand or technical name. */
export function isCopy(text: string): boolean {
  if (!LETTER.test(text)) return false;
  const words = text.match(/[\p{L}][\p{L}\p{N}_.-]*/gu) ?? [];
  return words.some((word) => !SAME_IN_EVERY_LOCALE.has(word.replace(/[.-]+$/, "")));
}

function attributeName(node: ts.JsxAttribute): string {
  return node.name.getText();
}

function literalText(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" ");
  }
  return undefined;
}

export function checkSource(path: string, source: string): Finding[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const findings: Finding[] = [];

  const report = (node: ts.Node, rule: RuleId, match: string) => {
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
    findings.push({ path, line: line + 1, column: character + 1, rule, match: match.trim().slice(0, 60) });
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (isCopy(node.text)) report(node, "text", node.text);
    } else if (ts.isJsxExpression(node) && node.expression !== undefined) {
      const parent = node.parent;
      const isChild = ts.isJsxElement(parent) || ts.isJsxFragment(parent);
      const text = literalText(node.expression);
      if (isChild && text !== undefined && isCopy(text)) report(node, "string", text);
    } else if (ts.isJsxAttribute(node) && READ_PROPS.has(attributeName(node)) && node.initializer !== undefined) {
      const init = node.initializer;
      const text = ts.isStringLiteral(init)
        ? init.text
        : ts.isJsxExpression(init) && init.expression !== undefined
          ? literalText(init.expression)
          : undefined;
      if (text !== undefined && isCopy(text)) report(node, "attribute", `${attributeName(node)}="${text}"`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return findings;
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (full.endsWith(".tsx") && !SKIPPED.some((pattern) => pattern.test(full))) yield full;
  }
}

export function checkRepository(root: string): Finding[] {
  const findings: Finding[] = [];
  for (const file of walk(join(root, SCOPE))) {
    const path = relative(root, file).split(sep).join("/");
    findings.push(...checkSource(path, readFileSync(file, "utf8")));
  }
  return findings;
}

function main(): void {
  const root = process.argv[2] ?? fileURLToPath(new URL("../..", import.meta.url));
  const findings = checkRepository(root);
  for (const f of findings) console.error(`${f.path}:${f.line}:${f.column} ${f.rule} ${f.match}`);
  if (findings.length > 0) {
    console.error(
      `\nstudio-i18n: ${findings.length} literal(s) shown to people without the catalogue. ` +
        "Add the words to apps/studio/src/i18n/messages (en and ar) and render them with useT().",
    );
    process.exit(1);
  }
  console.log("studio-i18n: every Studio literal goes through the catalogue.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
