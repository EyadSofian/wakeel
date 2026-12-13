/**
 * Plural blocks inside catalogue messages. English has two plural forms and Arabic six (zero, one,
 * two, few, many, other), so a plural cannot be built in code with `n === 1 ? "run" : "runs"`. A
 * message carries every form it needs, in the ICU shape translators already know:
 *
 *   "{count, plural, one {# run} other {# runs}}"
 *   "{count, plural, =0 {لا تشغيلات} one {تشغيل واحد} two {تشغيلان} few {# تشغيلات} other {# تشغيلًا}}"
 *
 * `=N` matches the exact number first, then the locale's category from `Intl.PluralRules`, then
 * `other`. `#` is the number, formatted for the locale. Only `plural` is supported: selects and
 * nesting beyond one level are not needed by the Studio's copy and are left as written.
 */

const BLOCK_START = /\{(\w+),\s*plural,\s*/g;

/** Reads `key {text}` pairs until the block's closing brace. Returns the forms and the end index. */
function readForms(source: string, from: number): { forms: Map<string, string>; end: number } | undefined {
  const forms = new Map<string, string>();
  let i = from;
  while (i < source.length) {
    while (source[i] === " " || source[i] === "\n") i++;
    if (source[i] === "}") return { forms, end: i + 1 };
    const keyMatch = /^(=\d+|zero|one|two|few|many|other)\s*\{/.exec(source.slice(i));
    if (keyMatch === null) return undefined;
    const key = keyMatch[1] as string;
    i += keyMatch[0].length;
    let depth = 1;
    const start = i;
    while (i < source.length && depth > 0) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") depth--;
      i++;
    }
    if (depth !== 0) return undefined;
    forms.set(key, source.slice(start, i - 1));
  }
  return undefined;
}

/**
 * Replaces each plural block whose variable is in `params` with the form for its number. A block
 * whose variable is missing or not a number is left as written, so review sees it.
 */
export function formatPlurals(
  template: string,
  params: Readonly<Record<string, string | number>> | undefined,
  locale: string,
): string {
  if (params === undefined || !template.includes("plural")) return template;
  const rules = new Intl.PluralRules(locale);
  const numbers = new Intl.NumberFormat(locale);
  let out = "";
  let last = 0;
  BLOCK_START.lastIndex = 0;
  for (let match = BLOCK_START.exec(template); match !== null; match = BLOCK_START.exec(template)) {
    const name = match[1] as string;
    const parsed = readForms(template, match.index + match[0].length);
    const value = params[name];
    if (parsed === undefined || typeof value !== "number") continue;
    const form = parsed.forms.get(`=${value}`) ?? parsed.forms.get(rules.select(value)) ?? parsed.forms.get("other");
    if (form === undefined) continue;
    out += template.slice(last, match.index) + form.replaceAll("#", numbers.format(value));
    last = parsed.end;
    BLOCK_START.lastIndex = parsed.end;
  }
  return out + template.slice(last);
}
