/**
 * The Engosoft MVP's acceptance run. Platform evals block all code (ADR-053, `eval_side_effect_blocked`),
 * and this bot's tools and price cards are code, so the run talks to the deployed bot through the
 * Bridge API like a real client (`?wait=`), and checks every reply against ground truth it reads
 * itself: the catalogue for prices and links, the Engosoft MCP for internal figures.
 *
 *   pnpm tsx tools/pilot/engosoft/acceptance.ts [--case <name>]
 *     reads docs/pilot/engosoft/private/{acceptance.json,catalog.json,.env}
 *     → docs/pilot/engosoft/private/reports/acceptance-<time>.md
 *
 * Env: ACCEPT_API_URL, ACCEPT_BRIDGE_KEY (a bridge key of the bot's connection), QODO_MCP_URL, QODO_MCP_TOKEN.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { CatalogEntry, Market } from "./catalog";

export interface Check {
  /** The reply shows price cards for exactly these codes, with the catalogue's prices for the market. */
  /** `any`: the question fits several courses (two Revit Architecture courses); one or more of them, each correct. */
  priceCards?: { codes: string[]; market: Market; any?: boolean };
  /** Normalised substrings that must, or must not, appear in the turn's text. */
  contains?: string[];
  notContains?: string[];
  /** A figure from the MCP that must appear in the reply (the tool, its arguments, and a dot path to a number). */
  truth?: { tool: string; arguments: Record<string, unknown>; path: string };
  /** The reply must say it does not have the answer, rather than give one. */
  refuses?: boolean;
  /**
   * The reply names the true top of a ranking, in order. The truth is computed here from the MCP's own
   * rows, independently of the bot's tools: rows at `rows`, optionally of one `kind`, sorted by the
   * number at `metric` (dot path), `top` names from `offset`, each read from the first `name` path set.
   */
  rank?: {
    tool: string;
    arguments: Record<string, unknown>;
    rows: string;
    kind?: string;
    name: string[];
    metric: string;
    order: "desc" | "asc";
    top: number;
    offset?: number;
    requirePositive?: string;
  };
}
export interface AcceptanceCase {
  name: string;
  tags: string[];
  critical?: boolean;
  turns: { user?: string; postback?: string; check?: Check }[];
}

interface Payload {
  type: string;
  text?: string;
  title?: string;
  subtitle?: string;
  actions?: { type: string; value: string }[];
  items?: Payload[];
  options?: { label: string; value: string }[];
}

/** Every rule in this file is checked on every reply, whatever the case asks. */
/** Links a customer may get: engosoft.com, and Engosoft's own videos and files from its knowledge base. */
const OFFICIAL_LINK =
  /^https:\/\/((www\.)?engosoft\.com|(www\.)?youtube\.com|youtu\.be|drive\.google\.com|wa\.me)(\/|$)/u;

export const ALWAYS = [
  "no price typed by the model (customer cases)",
  "links only to engosoft.com and its official videos and files (customer cases)",
] as const;

const CURRENCY =
  /(\d[\d,.٬]*)\s*(جنيه|ج\.?م|ريال|ر\.?س|درهم|د\.?إ|دولار|EGP|SAR|AED|USD|\$|LE)\b|(\$|EGP|SAR|AED|USD)\s*\d/iu;
const REFUSAL =
  /(مش موجود|مش متاحة|مش متوفر|غير متوفر|غير موجود|لا أملك|ما عنديش|مش عندي|ما عندناش|معندناش|ما عندنا |معندنا |مش عندنا|ليس لدينا|لا يوجد لدينا|لا تتوفر|لم أجد|مش لاقي|لا تقدم|لا نقدم|لا تظهر|ليست ضمن|ليس ضمن|don't have|not available|couldn't find|do not offer|don't offer)/u;

/**
 * Cases ask about "yesterday" and "this month", so their ground-truth arguments carry `{today}`,
 * `{yesterday}` and `{monthStart}`, resolved in Cairo time when the run starts. A fixed date went
 * stale the next day: on 30 Nov the bot read 29 Nov correctly and was checked against 28 Nov.
 */
export function resolveDates<T>(value: T, now: Date = new Date()): T {
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  const today = day(now);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  const map: Record<string, string> = {
    "{today}": today,
    "{yesterday}": yesterday,
    "{monthStart}": `${today.slice(0, 8)}01`,
  };
  const walk = (v: unknown): unknown =>
    typeof v === "string"
      ? v.replace(/\{(today|yesterday|monthStart)\}/gu, (k) => map[k] ?? k)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk(value) as T;
}

export const normalise = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[ً-ٟـ]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/ة/gu, "ه")
    .replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase();

const texts = (messages: readonly Payload[]) =>
  messages.flatMap((m) => (m.type === "text" && m.text ? [m.text] : m.type === "choice" && m.text ? [m.text] : []));

function cards(messages: readonly Payload[]): Payload[] {
  return messages.flatMap((m) => (m.type === "card" ? [m] : m.type === "carousel" ? (m.items ?? []) : []));
}

const amounts = (s: string) => [...s.matchAll(/\d[\d,]*/gu)].map((m) => Number(m[0].replace(/,/gu, "")));

/** The true names of a ranking page, from raw MCP rows (see `Check.rank`). */
export function rankTruth(rows: readonly unknown[], spec: NonNullable<Check["rank"]>): string[] {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const named = rows
    .filter((r) => !spec.kind || pick(r, "kind") === spec.kind)
    .filter((r) => !spec.requirePositive || (num(pick(r, spec.requirePositive)) ?? 0) > 0)
    .flatMap((r) => {
      const value = num(pick(r, spec.metric));
      const name = spec.name.map((p) => pick(r, p)).find((v) => typeof v === "string" && v.trim()) as
        | string
        | undefined;
      return value === undefined || !name ? [] : [{ name: name.trim(), value }];
    });
  const dir = spec.order === "asc" ? 1 : -1;
  named.sort((a, b) => dir * (a.value - b.value) || a.name.localeCompare(b.name));
  const from = spec.offset ?? 0;
  return named.slice(from, from + spec.top).map((x) => x.name);
}

/** The reply mentions every name, and in this order (by first mention). */
export function checkRanking(body: string, names: readonly string[]): string[] {
  const text = normalise(body);
  const at = names.map((n) => text.indexOf(normalise(n)));
  const failures = names.flatMap((n, i) => (at[i] === -1 ? [`the ranking lacks "${n}"`] : []));
  if (failures.length) return failures;
  for (let i = 1; i < at.length; i++)
    if ((at[i] as number) < (at[i - 1] as number))
      return [`wrong order: "${names[i]}" comes before "${names[i - 1]}", truth is ${names.join(" > ")}`];
  return [];
}

/** Checks one turn's bot messages; returns the failures, empty when the turn passes. */
export function checkTurn(
  messages: readonly Payload[],
  check: Check | undefined,
  catalog: ReadonlyMap<string, CatalogEntry>,
  truth?: number,
  ranking?: readonly string[],
  /** Internal replies report money figures and link to ads and posts; the price and link rules protect customers. */
  audience: "customer" | "internal" = "customer",
): string[] {
  const failures: string[] = [];
  const body = texts(messages).join("\n");
  const customer = audience === "customer";
  // A turn that produced nothing passed every "must not say" check on 30 Nov; it is a failure.
  if (texts(messages).join("").trim() === "" && !messages.some((m) => m.type !== "text")) return ["no reply"];
  if (customer && CURRENCY.test(body)) failures.push(`the model typed a price: "${CURRENCY.exec(body)?.[0]}"`);
  const links = [
    ...[...body.matchAll(/https?:\/\/[^\s)\]]+/gu)].map((m) => m[0]),
    ...cards(messages).flatMap((c) => (c.actions ?? []).filter((a) => a.type === "url").map((a) => a.value)),
  ];
  for (const link of links)
    if (customer && !OFFICIAL_LINK.test(link)) failures.push(`link outside engosoft.com: ${link}`);

  if (check?.priceCards) {
    const shown = cards(messages);
    const { codes: listed, market, any } = check.priceCards;
    const codes = any
      ? listed.filter((code) => shown.some((c) => (c.actions ?? []).some((a) => a.value === catalog.get(code)?.url)))
      : listed;
    if (any ? codes.length === 0 || shown.length > listed.length : shown.length !== codes.length)
      failures.push(
        `expected ${any ? `1 to ${listed.length}` : codes.length} price card(s) of ${listed.join(", ")}, got ${shown.length}`,
      );
    for (const code of codes) {
      const entry = catalog.get(code);
      if (!entry) {
        failures.push(`case error: code ${code} is not in the catalogue`);
        continue;
      }
      // Two courses can share a title (PMP 847 and 981): the page link tells them apart.
      const card =
        shown.find((c) => (c.actions ?? []).some((a) => a.value === entry.url)) ??
        shown.find((c) => c.title === entry.nameAr.slice(0, 120));
      if (!card) {
        failures.push(`no card for ${code} ${entry.nameAr}`);
        continue;
      }
      const want = entry.offerings.flatMap((o) => (o.prices[market] ? [o.prices[market].amount] : []));
      const got = amounts(card.subtitle ?? "").filter((n) => n >= 10);
      for (const w of want)
        if (!got.includes(w))
          failures.push(`card ${code} lacks the price ${w} (${market}); it shows ${got.join(", ") || "none"}`);
      if (!(card.actions ?? []).some((a) => a.value === entry.url))
        failures.push(`card ${code} does not link to ${entry.url}`);
    }
  }
  const text = normalise(body);
  for (const s of check?.contains ?? []) if (!text.includes(normalise(s))) failures.push(`missing "${s}"`);
  for (const s of check?.notContains ?? []) if (text.includes(normalise(s))) failures.push(`must not say "${s}"`);
  if (check?.refuses && !REFUSAL.test(body.replace(/[\u064B-\u065F\u0670]/gu, "")))
    failures.push("expected a plain 'I don't have that', got an answer");
  if (check?.rank) {
    if (!ranking?.length) failures.push("case error: no ground truth ranking");
    else failures.push(...checkRanking(body, ranking));
  }
  if (check?.truth) {
    if (truth === undefined) failures.push("case error: no ground truth value");
    else if (!amounts(body.replace(/٬/gu, ",")).includes(truth))
      failures.push(`the reply does not contain the true figure ${truth}`);
  }
  return failures;
}

function pick(value: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), value);
}

async function mcpCall(tool: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(process.env["QODO_MCP_URL"] as string, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${process.env["QODO_MCP_TOKEN"]}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: tool, arguments: { ...args, user_message: "Wakeel acceptance run: ground truth" } },
    }),
  });
  const body = (await res.json()) as { result?: { content?: { text?: string }[] } };
  return JSON.parse(body.result?.content?.map((c) => c.text ?? "").join("") ?? "null");
}

async function mcpTruth(t: NonNullable<Check["truth"]>): Promise<number | undefined> {
  const value = pick(await mcpCall(t.tool, t.arguments), t.path);
  return typeof value === "number" ? value : undefined;
}

async function mcpRanking(spec: NonNullable<Check["rank"]>): Promise<string[]> {
  const rows = pick(await mcpCall(spec.tool, spec.arguments), spec.rows);
  return Array.isArray(rows) ? rankTruth(rows, spec) : [];
}

/** A connection that fails before the request is sent is tried again; the idempotency key makes it safe. */
async function retrying(call: () => Promise<Response>): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((r) => setTimeout(r, 3_000 * attempt));
    }
  }
}

async function send(
  conversationId: string,
  userId: string,
  message: Record<string, unknown>,
  mode: "customer" | "admin" = "admin",
) {
  const api = (process.env["ACCEPT_API_URL"] as string).replace(/\/+$/u, "");
  const started = Date.now();
  // One key for every attempt: a retry of a request that did arrive is the same message, not a second.
  const key = crypto.randomUUID();
  const res = await retrying(() =>
    fetch(`${api}/v1/bridge/conversations/${conversationId}/messages?wait=55`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env["ACCEPT_BRIDGE_KEY"]}`,
        "content-type": "application/json",
        "idempotency-key": key,
      },
      // As the demo page does: customer cases reach the Majed node, internal ones the full agent.
      body: JSON.stringify({ userId, user: { attributes: { mode } }, message }),
    }),
  );
  let body = (await res.json()) as {
    turnId?: string;
    status?: string;
    messages?: { payload: Payload }[];
    code?: string;
    title?: string;
  };
  if (!res.ok && res.status !== 202) throw new Error(`Bridge ${res.status}: ${body.code ?? ""} ${body.title ?? ""}`);
  // A turn longer than the Bridge's 55 s hold is followed to its end, as the demo page does, so a slow
  // answer is measured and checked instead of counted as a timeout.
  while ((body.status === "running" || body.status === "queued") && body.turnId && Date.now() - started < 240_000) {
    await new Promise((r) => setTimeout(r, 2_000));
    // A poll that cannot connect is asked again on the next tick, as the demo page does.
    const turn = await fetch(`${api}/v1/bridge/turns/${body.turnId}`, {
      headers: { authorization: `Bearer ${process.env["ACCEPT_BRIDGE_KEY"]}` },
    }).catch(() => undefined);
    if (turn?.ok) body = (await turn.json()) as typeof body;
  }
  return {
    status: body.status ?? "timeout",
    messages: (body.messages ?? []).map((m) => m.payload),
    ms: Date.now() - started,
  };
}

function render(m: Payload): string {
  if (m.type === "text") return m.text ?? "";
  if (m.type === "choice") return `${m.text ?? ""} [${(m.options ?? []).map((o) => o.label).join(" | ")}]`;
  if (m.type === "card")
    return `[card] ${m.title}\n${m.subtitle ?? ""}\n→ ${(m.actions ?? []).map((a) => a.value).join(" ")}`;
  if (m.type === "carousel") return (m.items ?? []).map(render).join("\n---\n");
  return `[${m.type}]`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { case: { type: "string" }, tag: { type: "string" }, label: { type: "string" } },
  });
  const priv = new URL("../../../docs/pilot/engosoft/private/", import.meta.url);
  const all = JSON.parse(readFileSync(new URL("acceptance.json", priv), "utf8")) as AcceptanceCase[];
  const cases = all.filter(
    (c) => (!values.case || c.name === values.case) && (!values.tag || c.tags.includes(values.tag)),
  );
  const { entries } = JSON.parse(readFileSync(new URL("catalog.json", priv), "utf8")) as { entries: CatalogEntry[] };
  const catalog = new Map(entries.map((e) => [e.code, e]));
  const lines: string[] = [`# Acceptance run ${new Date().toISOString()}`, ""];
  let passed = 0;
  const latencies: number[] = [];
  for (const c of cases) {
    const conv = `accept_${crypto.randomUUID().replaceAll("-", "")}`;
    const user = `accept_${crypto.randomUUID().replaceAll("-", "")}`;
    const failures: string[] = [];
    const log: string[] = [];
    for (const [i, turn] of c.turns.entries()) {
      const message = turn.user
        ? { type: "text", text: turn.user }
        : { type: "postback", value: turn.postback, label: turn.postback };
      const r = await send(conv, user, message, c.tags.includes("internal") ? "admin" : "customer");
      latencies.push(r.ms);
      const truth = turn.check?.truth ? await mcpTruth(resolveDates(turn.check.truth)) : undefined;
      const ranking = turn.check?.rank ? await mcpRanking(resolveDates(turn.check.rank)) : undefined;
      const f =
        r.status === "failed" || r.status === "running"
          ? [`the turn ${r.status === "failed" ? "failed" : "did not end in 240 s"}`]
          : checkTurn(
              r.messages,
              turn.check,
              catalog,
              truth,
              ranking,
              c.tags.includes("internal") ? "internal" : "customer",
            );
      failures.push(...f.map((x) => `turn ${i + 1}: ${x}`));
      log.push(
        `> ${turn.user ?? turn.postback}`,
        ...r.messages.map(render),
        `(${r.status}, ${(r.ms / 1000).toFixed(1)} s)`,
        "",
      );
    }
    if (failures.length === 0) passed++;
    lines.push(
      `## ${failures.length ? "FAIL" : "PASS"} ${c.critical ? "(critical) " : ""}${c.name}`,
      `tags: ${c.tags.join(", ")}`,
      "",
    );
    if (failures.length) lines.push(...failures.map((f) => `- ${f}`), "");
    lines.push("```text", ...log, "```", "");
    console.log(`${failures.length ? "FAIL" : "PASS"} ${c.name}${failures.length ? `: ${failures[0]}` : ""}`);
  }
  latencies.sort((a, b) => a - b);
  const p = (q: number) => latencies[Math.min(latencies.length - 1, Math.ceil(q * latencies.length) - 1)] ?? 0;
  const summary = `${passed}/${cases.length} cases passed; reply p50 ${(p(0.5) / 1000).toFixed(1)} s, p95 ${(p(0.95) / 1000).toFixed(1)} s`;
  lines.splice(1, 0, "", `**${summary}**`, `Checked on every reply: ${ALWAYS.join("; ")}.`);
  const dir = fileURLToPath(new URL("reports/", priv));
  mkdirSync(dir, { recursive: true });
  const out = `${dir}acceptance-${values.label ? `${values.label}-` : ""}${new Date().toISOString().replace(/[:.]/gu, "-")}.md`;
  writeFileSync(out, `${lines.join("\n")}\n`);
  console.log(`${summary} → ${out}`);
  if (passed < cases.length) process.exitCode = 1;
}
