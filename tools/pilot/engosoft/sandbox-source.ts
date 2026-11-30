/**
 * Embeds a function written here into a code tool's sandbox body.
 *
 * Why: the build scripts run under tsx, whose compiler keeps function names by wrapping them in a
 * `__name(fn, "name")` helper it defines once per module. `fn.toString()` carries those calls but not
 * the helper, so in the sandbox every embedded function threw "'__name' is not defined". On
 * 2026-11-30 that failed every insightsRank call in production. The shim below defines `__name` as
 * the identity; `var` makes a second embedding in the same body harmless.
 */
export const NAME_SHIM = 'var __name = typeof __name === "function" ? __name : (fn) => fn;';

/** `const <name> = <function source>;`, preceded by the `__name` shim. */
// biome-ignore lint/complexity/noBannedTypes: any function's own source is embedded as written.
export function sandboxSource(name: string, fn: Function): string {
  return `${NAME_SHIM}\nconst ${name} = ${fn.toString()};`;
}
