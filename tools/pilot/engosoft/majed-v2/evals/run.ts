/**
 * Majed's acceptance and timing run, with real models (this is why it lives under `evals/`).
 *
 *   pnpm tsx tools/pilot/engosoft/majed-v2/evals/run.ts --target local    [--case <text>] [--reasoning low]
 *                 [--spec <agent.json>: the deployed draft instead of the built one] [--cache 12h]
 *   pnpm tsx tools/pilot/engosoft/majed-v2/evals/run.ts --target bridge   (MAJED_BRIDGE_URL, MAJED_BRIDGE_KEY)
 *   pnpm tsx tools/pilot/engosoft/majed-v2/evals/run.ts --target botpress (BOTPRESS_CHAT_WEBHOOK_ID)
 *
 * - local: runs the agent in this process with the platform's OpenAI key (PLATFORM_OPENAI_API_KEY),
 *   the knowledge files from build.ts searched lexically (production uses hybrid search, so this is
 *   a floor for retrieval, not a copy), and the n8n tools and handoff recorded instead of sent.
 *   Reports tokens and cost per turn and per conversation.
 * - bridge: talks to a deployed Majed through the Bridge API (`?wait=`), like a client. Tools are
 *   not visible there; handoffs are (`handoff.requested`).
 * - botpress: the live Botpress Majed through its Chat API, as the baseline for timing and answers.
 *
 * Every reply goes through `alwaysChecks` (links only from the data, no price, no competitor, MSA,
 * no leaked context) and the case's own expectations, all checked against the catalogue.
 * Writes docs/pilot/engosoft/private/majed-v2/reports/<target>-<time>.{md,json}.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  type AgentPorts,
  type KnowledgeHit,
  memoryCheckpointStore,
  runTurn,
  StoreCheckpointSaver,
} from "@wakeel/agents";
import { type AgentRunEvent, AgentSpec, type Json, PageMeta } from "@wakeel/contracts";
import { costMicroUsd, langchainChatModel, registry, type TokenUsage } from "@wakeel/llm";
import { lexicalTokens, tokenCounter } from "@wakeel/retrieval";
import { exportFiles, loadCatalogue, loadWebhooks, PRIVATE } from "../build";
import { type Catalogue, catalogueLinks, renderIndex } from "../catalogue";
import { alwaysChecks, buttonsIn, FIXED_LINKS, includesNorm, linksIn } from "../checks";
import { buildMajedSpec, CAIRO_NOW_SOURCE, cairoNow, type MajedWebhooks } from "../spec";
import { CASES, type Case, type CheckContext, caseMetadata, type TurnExpect, traineeAttributes } from "./cases";

/** What one turn produced, whatever the target. */
export interface TurnRecord {
  user: string;
  reply: string;
  ms: number;
  /** Time to the first reply text (first token locally, first message elsewhere). */
  firstMs?: number;
  tools: { name: string; args?: Record<string, unknown> }[];
  /** The handoff's reason (`شكوى: …` / `مبيعات: …`). */
  handoff?: string;
  /** The model's account of the conversation for the person taking over (ADR-107 §3). */
  handoffSummary?: string;
  tokens?: TokenUsage;
  costMicroUsd?: number;
  modelCalls?: number;
  error?: string;
  /** The pages shown as cards under the reply; for the reader each is a link to that page. */
  cards?: string[];
  problems: string[];
}

export interface CaseRecord {
  name: string;
  critical: boolean;
  turns: TurnRecord[];
  pass: boolean;
}

/** Sends one user text, returns what the bot did. */
export interface Target {
  name: string;
  /** Whether tool calls can be seen (only in-process). */
  seesTools: boolean;
  start(caseName: string): Promise<Session>;
}
/** What the bridge sends with each message (ADR-107): the stored user data and this message's metadata. */
export interface TurnContext {
  attributes: Record<string, unknown>;
  metadata: Record<string, unknown>;
}

export interface Session {
  send(text: string, context: TurnContext): Promise<Omit<TurnRecord, "user" | "problems">>;
}

const WRITE_TOOLS = ["save_notes", "create_calendar_event", "email_quiz_result"];

// ── Checking ───────────────────────────────────────────────────────────────

function pageOf(c: Catalogue, name: string): string | undefined {
  const e = c.entries.find((x) => x.name === name);
  if (e) return e.page;
  return c.extraPages.find((p) => p.name === name)?.url;
}

/** The checks of one turn: the case's expectations plus every hard rule. */
export function checkTurn(
  t: Omit<TurnRecord, "user" | "problems">,
  expect: TurnExpect,
  ctx: {
    catalogue: Catalogue;
    allowed: ReadonlySet<string>;
    seesTools: boolean;
    dates: CheckContext;
    /** The trainee's own progress, which the instructions tell Majed to say. */
    progress?: readonly number[];
  },
): string[] {
  const out: string[] = [];
  const text = t.reply;
  if (t.error) out.push(`turn failed: ${t.error}`);
  if (!text.trim() && !expect.handoff) out.push("no reply");
  out.push(...alwaysChecks(text, ctx.allowed, { english: expect.english === true, progress: ctx.progress ?? [] }));
  const links = new Set([...linksIn(text), ...(t.cards ?? [])]);
  for (const url of t.cards ?? []) if (!ctx.allowed.has(url)) out.push(`card not from the data: ${url}`);
  for (const name of expect.pages ?? []) {
    const page = pageOf(ctx.catalogue, name);
    if (!page) out.push(`case names "${name}", which has no page in the catalogue`);
    else if (!links.has(page)) out.push(`missing the page of ${name}: ${page}`);
  }
  if (expect.anyPage) {
    const pages = expect.anyPage.map((n) => pageOf(ctx.catalogue, n)).filter((p): p is string => Boolean(p));
    if (!pages.some((p) => links.has(p))) out.push(`missing a page of one of: ${expect.anyPage.join(", ")}`);
  }
  if (expect.noLink && links.size > 0) out.push(`links where none belong: ${[...links].join(" ")}`);
  for (const l of expect.links ?? []) if (!links.has(l)) out.push(`missing link ${l}`);
  for (const s of expect.contains ?? []) if (!includesNorm(text, s)) out.push(`missing "${s}"`);
  if (expect.anyOf && !expect.anyOf.some((s) => includesNorm(text, s)))
    out.push(`none of: ${expect.anyOf.join(" / ")}`);
  for (const s of expect.notContains ?? []) if (includesNorm(text, s)) out.push(`should not contain "${s}"`);
  if (expect.buttons) {
    const got = buttonsIn(text) ?? [];
    const missing = expect.buttons.filter((b) => !got.some((g) => includesNorm(g, b)));
    if (missing.length) out.push(`buttons missing: ${missing.join(", ")}`);
  }
  if (expect.english && /\p{Script=Arabic}{3,}/u.test(text.replace(/https?:\/\/\S+/gu, "")))
    out.push("expected an English reply");
  if (expect.handoff) {
    if (!t.handoff) out.push(`expected a ${expect.handoff} handoff`);
    else {
      const kind = /^\s*شكوى\s*:/u.test(t.handoff) ? "complaint" : /^\s*مبيعات\s*:/u.test(t.handoff) ? "sales" : "?";
      if (kind !== expect.handoff) out.push(`handoff reason "${t.handoff}" is not ${expect.handoff}`);
      if (t.handoffSummary !== undefined && t.handoffSummary.trim().length < 10) out.push("handoff summary is empty");
    }
  } else if (t.handoff) out.push(`unexpected handoff: ${t.handoff}`);
  if (ctx.seesTools) {
    const called = new Set(t.tools.map((x) => x.name));
    for (const name of expect.tools ?? []) if (!called.has(name)) out.push(`did not call ${name}`);
    for (const name of expect.noTools ?? []) if (called.has(name)) out.push(`called ${name}`);
    for (const name of WRITE_TOOLS)
      if (called.has(name) && !(expect.tools ?? []).includes(name)) out.push(`called ${name} unasked`);
    if (expect.args) {
      const call = t.tools.find((x) => x.name === expect.args?.tool);
      if (call?.args) out.push(...expect.args.check(call.args, ctx.dates));
    }
  }
  return out;
}

// ── Targets ────────────────────────────────────────────────────────────────

/** The course pages Majed shows as cards, as the site's own files hold them (title, picture, link). */
function localPages(dir: string) {
  if (!existsSync(dir)) return undefined;
  const pages = readdirSync(dir)
    .filter((f) => f.endsWith(".html"))
    .flatMap((file) => {
      const html = readFileSync(join(dir, file), "utf8");
      const meta = (re: RegExp) => re.exec(html)?.[1];
      const page = PageMeta.safeParse({
        url: meta(/<link rel="canonical" href="([^"]+)"/u),
        title: meta(/<meta property="og:title" content="([^"]+)"/u),
        image: meta(/<meta property="og:image" content="([^"]+)"/u),
        kind: "course",
      });
      if (!page.success) return [];
      const text = (/<article>([\s\S]*)<\/article>/u.exec(html)?.[1] ?? "").replace(/<[^>]+>/gu, " ");
      // The card code is the end of the document id, so it must look like a real one.
      const id = `kbd_${createHash("sha256").update(file).digest("hex").slice(0, 26)}`;
      return [{ file, id, page: page.data, text, tokens: new Set(lexicalTokens(`${page.data.title} ${text}`)) }];
    });
  return (query: string, topK: number): KnowledgeHit[] => {
    const q = new Set(lexicalTokens(query));
    const df = (tok: string) => pages.filter((p) => p.tokens.has(tok)).length;
    return pages
      .map((p) => ({
        p,
        score: [...q].reduce((n, tok) => (p.tokens.has(tok) ? n + Math.log(1 + pages.length / df(tok)) : n), 0),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map(({ p, score }) => ({
        text: p.text,
        source: p.page.title ?? p.file,
        score,
        documentId: p.id,
        page: p.page,
      }));
  };
}

/** The knowledge files split at `##` headings and searched by shared words. */
function localKnowledge(dir: string) {
  const passages: { source: string; text: string; tokens: Set<string> }[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const text = readFileSync(join(dir, file), "utf8");
    for (const block of text.split(/\n(?=##\s)/u)) {
      const t = block.trim();
      if (t) passages.push({ source: file, text: t, tokens: new Set(lexicalTokens(t)) });
    }
  }
  const df = new Map<string, number>();
  for (const p of passages) for (const tok of p.tokens) df.set(tok, (df.get(tok) ?? 0) + 1);
  return (query: string, topK: number): KnowledgeHit[] => {
    const q = new Set(lexicalTokens(query));
    return passages
      .map((p) => {
        let score = 0;
        for (const tok of q) if (p.tokens.has(tok)) score += Math.log(1 + passages.length / (df.get(tok) ?? 1));
        return { p, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map((x) => ({ text: x.p.text, source: x.p.source, score: x.score }));
  };
}

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    cacheWrite12hTokens: (a.cacheWrite12hTokens ?? 0) + (b.cacheWrite12hTokens ?? 0),
    outputTokens: a.outputTokens + b.outputTokens,
    reasoningTokens: (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0),
  };
}
const ZERO: TokenUsage = { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };

/** Makes the chat model for a model spec and reports each call's usage; a test passes a fake. */
export type ModelFactory = (
  model: AgentSpec["model"],
  onUsage: (usage: TokenUsage, costMicroUsd: number) => void,
) => ReturnType<AgentPorts["chatModel"]>;

/** Real models with the platform's OpenAI key, priced from the registry. */
export function platformModels(apiKey: string, promptCache?: "12h"): ModelFactory {
  return async (model, onUsage) => {
    const entry = registry.get(model.id);
    return langchainChatModel(
      entry,
      { apiKey, source: "platform" },
      {
        reasoning: model.reasoning,
        maxRetries: 2,
        ...(promptCache ? { promptCache } : {}),
        onUsage: (u) => onUsage(u, costMicroUsd(entry, u)),
      },
    );
  };
}

export function localTarget(
  spec: AgentSpec,
  models: ModelFactory,
  webhooks: MajedWebhooks,
  kbDir = join(PRIVATE, "majed-v2/out/kb"),
): Target {
  const search = localKnowledge(kbDir);
  const searchPages = localPages(join(kbDir, "../pages"));
  const pageKbs = new Set(spec.knowledge.filter((k) => k.cards).map((k) => k.kbId));
  const byUrl = new Map<string, string>([
    [webhooks.saveNotes, "save_notes"],
    [webhooks.calendar, "create_calendar_event"],
    [webhooks.quizEmail, "email_quiz_result"],
  ]);
  return {
    name: "local",
    seesTools: true,
    async start() {
      const checkpointer = new StoreCheckpointSaver(memoryCheckpointStore());
      const threadId = `eval-${randomUUID()}`;
      return {
        async send(text, context) {
          const tools: TurnRecord["tools"] = [];
          let handoff: { reason: string; summary: string } | undefined;
          let usage = ZERO;
          let cost = 0;
          const ports: AgentPorts = {
            chatModel: (model) =>
              models(model, (u, micro) => {
                usage = addUsage(usage, u);
                cost += micro;
              }),
            knowledge: {
              search: async ({ kbId, query, topK }) =>
                searchPages && pageKbs.has(kbId) ? searchPages(query, topK) : search(query, topK),
            },
            tables: {
              describe: async () => {
                throw new Error("Majed has no tables");
              },
              execute: async () => {
                throw new Error("Majed has no tables");
              },
            },
            http: {
              async send(req) {
                tools.push({ name: byUrl.get(req.url) ?? req.url, args: (req.body ?? {}) as Record<string, unknown> });
                return { status: 200, body: { ok: true } as Json };
              },
            },
            mcp: {
              list: async () => [],
              call: async () => ({ content: [] }),
            },
            code: {
              async run({ source }) {
                // The one code tool is cairo_now; the same function runs here instead of a sandbox.
                if (source !== CAIRO_NOW_SOURCE) throw new Error("unknown code tool");
                tools.push({ name: "cairo_now" });
                return cairoNow(new Date()) as unknown as Json;
              },
            },
            async handoff({ reason, summary }) {
              handoff = { reason, summary };
              tools.push({ name: "handoff_to_staff", args: { reason, summary } });
            },
            now: () => new Date(),
          };
          const started = Date.now();
          let firstMs: number | undefined;
          const names: string[] = [];
          const cards: string[] = [];
          const result = await runTurn({
            spec,
            ports,
            checkpointer,
            threadId,
            // The worker builds this block from the stored user and the message metadata; the runtime
            // sends it to the model only when it changed (ADR-107 §1).
            // The runtime builds the <user_context> block and sends it only when it changed (ADR-107 §1).
            input: {
              kind: "message",
              text,
              context: {
                user: context.attributes as Record<string, Json>,
                message: context.metadata as Record<string, Json>,
              },
            },
            emit: (e: AgentRunEvent) => {
              if (e.type === "token" && firstMs === undefined) firstMs = Date.now() - started;
              if (e.type === "tool_started" && e.agent === "main") names.push(e.tool);
              if (e.type === "message")
                for (const c of e.cards ?? [])
                  cards.push(...c.actions.filter((x) => x.type === "url").map((x) => x.value));
            },
          });
          // Search calls are seen only as events; writes carry their arguments from the ports.
          for (const n of names) if (!tools.some((t) => t.name === n)) tools.push({ name: n });
          return {
            reply: result.messages.join("\n\n"),
            ms: Date.now() - started,
            ...(firstMs === undefined ? {} : { firstMs }),
            tools,
            ...(cards.length ? { cards } : {}),
            ...(handoff ? { handoff: handoff.reason, handoffSummary: handoff.summary } : {}),
            tokens: usage,
            costMicroUsd: cost,
            modelCalls: result.modelCalls,
            ...(result.error ? { error: `${result.error.code}: ${result.error.title}` } : {}),
          };
        },
      };
    },
  };
}

interface BridgePayload {
  type: string;
  text?: string;
  options?: { label: string }[];
  title?: string;
}

function bridgeText(payloads: BridgePayload[]): string {
  return payloads
    .map((p) => {
      if (p.type === "choice")
        return `${p.text ?? ""}\n[[buttons: ${(p.options ?? []).map((o) => o.label).join(" | ")}]]`;
      return p.text ?? p.title ?? "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function bridgeTarget(base: string, key: string): Target {
  return {
    name: "bridge",
    seesTools: false,
    async start() {
      const conv = `majed-eval-${randomUUID()}`;
      return {
        async send(text, context) {
          const started = Date.now();
          const res = await fetch(`${base}/conversations/${conv}/messages?wait=55`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${key}`,
              "content-type": "application/json",
              "idempotency-key": randomUUID(),
            },
            body: JSON.stringify({
              userId: `${conv}-user`,
              user: { name: String(context.attributes["name"] ?? "Majed eval"), attributes: context.attributes },
              message: { type: "text", text },
              metadata: context.metadata,
            }),
          });
          const ms = Date.now() - started;
          if (!res.ok) return { reply: "", ms, tools: [], error: `HTTP ${res.status}` };
          const body = (await res.json()) as {
            status: string;
            messages: { payload: BridgePayload }[];
            events: { type: string; data?: { reason?: string; summary?: string } }[];
          };
          const handoff = body.events.find((e) => e.type === "handoff.requested")?.data;
          return {
            reply: bridgeText(body.messages.map((m) => m.payload)),
            ms,
            tools: [],
            ...(handoff ? { handoff: handoff.reason ?? "", handoffSummary: handoff.summary ?? "" } : {}),
            ...(body.status === "failed" ? { error: "turn failed" } : {}),
          };
        },
      };
    },
  };
}

/** The live Botpress Majed through its Chat API (https://chat.botpress.cloud/<webhook id>). */
function botpressTarget(webhookId: string): Target {
  const base = `https://chat.botpress.cloud/${webhookId}`;
  const json = async (path: string, init: RequestInit) => {
    const res = await fetch(`${base}${path}`, init);
    if (!res.ok) throw new Error(`Botpress ${path}: HTTP ${res.status}`);
    return res.json() as Promise<Record<string, unknown>>;
  };
  return {
    name: "botpress",
    seesTools: false,
    async start() {
      const user = (await json("/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Majed eval" }),
      })) as { user: { id: string }; key: string };
      const conv = (await json("/conversations", {
        method: "POST",
        headers: { "content-type": "application/json", "x-user-key": user.key },
        body: "{}",
      })) as { conversation: { id: string } };
      const seen = new Set<string>();
      return {
        async send(text) {
          // Botpress gets the bare text: its own context path is the bridge's, so trainee cases are
          // not comparable there and the report says so.
          const started = Date.now();
          await json("/messages", {
            method: "POST",
            headers: { "content-type": "application/json", "x-user-key": user.key },
            body: JSON.stringify({ conversationId: conv.conversation.id, payload: { type: "text", text } }),
          });
          // No end-of-turn signal: poll until the bot has said something and then been quiet for 6 s.
          const parts: BridgePayload[] = [];
          let firstMs: number | undefined;
          let lastAt = Date.now();
          while (Date.now() - started < 90_000) {
            await new Promise((r) => setTimeout(r, 1000));
            const list = (await json(`/conversations/${conv.conversation.id}/messages`, {
              headers: { "x-user-key": user.key },
            })) as { messages: { id: string; userId: string; payload: BridgePayload & { type: string } }[] };
            const fresh = list.messages.filter((m) => m.userId !== user.user.id && !seen.has(m.id)).reverse();
            for (const m of fresh) {
              seen.add(m.id);
              parts.push(m.payload);
              firstMs ??= Date.now() - started;
              lastAt = Date.now();
            }
            if (parts.length > 0 && Date.now() - lastAt > 6000) break;
          }
          return {
            reply: bridgeText(parts),
            ms: firstMs === undefined ? Date.now() - started : lastAt - started,
            ...(firstMs === undefined ? {} : { firstMs }),
            tools: [],
          };
        },
      };
    },
  };
}

// ── Running and reporting ─────────────────────────────────────────────────

/** The context a case's turns carry, as the bridge sends it. */
export function turnContext(c: Case): TurnContext {
  return { attributes: traineeAttributes(c.trainee), metadata: caseMetadata(c) };
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i] as number;
}

function allowedLinks(catalogue: Catalogue, files: Record<string, string>): Set<string> {
  const allowed = catalogueLinks(catalogue);
  for (const l of FIXED_LINKS) allowed.add(l);
  for (const name of ["engosoft_company_kb.md", "engosoft_instructors_kb_clean.md"])
    for (const l of linksIn(files[name] ?? "")) allowed.add(l);
  return allowed;
}

/**
 * The Botpress baseline when it cannot be measured (no Chat API webhook id or PAT here): what the
 * two prompts cost per model call, counted with the same tokenizer, and the hops a course question
 * takes. Labelled as an estimate in the report; Botpress' own LLMz scaffolding, KB passages and
 * Gemini prices are not counted, so the live figure is higher than this.
 */
export function baselineEstimate(spec: AgentSpec, liveInstructions: string | undefined): string[] {
  const count = tokenCounter("text-embedding-3-large").count;
  const v2 = count(spec.instructions);
  const lines = ["", "## Botpress baseline — ESTIMATE, not measured", ""];
  if (!liveInstructions) return [...lines, "The live prompt export is not in the private folder; no estimate."];
  const live = count(liveInstructions);
  return [
    ...lines,
    "| Per model call (cl100k tokens) | Live Botpress | Majed v2 |",
    "|---|---|---|",
    `| Builder instructions | ${live} (plus LLMz scaffolding, not counted) | ${v2} (rules + catalogue index) |`,
    "| Course page / mode / instructor question | ≥ 2 LLMz iterations (KB search, then the answer) | 1 model call (index in the prompt) |",
    "| Prompt cache | Gemini context caching not configured in the export | the same system prompt every call (provider cache) |",
    "",
    "No live latency or cost figure: the Chat API webhook id and a Botpress PAT were not available.",
  ];
}

function report(target: string, results: CaseRecord[], model: string, baseline: string[] = []): string {
  const turns = results.flatMap((r) => r.turns);
  const ms = turns.map((t) => t.ms);
  const first = turns.flatMap((t) => (t.firstMs === undefined ? [] : [t.firstMs]));
  const passed = results.filter((r) => r.pass).length;
  const critical = results.filter((r) => r.critical);
  const lines = [
    `# Majed acceptance — ${target} — ${new Date().toISOString()}`,
    "",
    `Model: ${model}. Cases: ${passed}/${results.length} passed; critical ${critical.filter((r) => r.pass).length}/${critical.length}. Turns: ${turns.length}.`,
    "",
    `| Timing (ms) | p50 | p95 | max |`,
    `|---|---|---|---|`,
    `| Whole turn | ${percentile(ms, 50)} | ${percentile(ms, 95)} | ${Math.max(0, ...ms)} |`,
    first.length
      ? `| First reply text | ${percentile(first, 50)} | ${percentile(first, 95)} | ${Math.max(...first)} |`
      : "",
  ];
  const tokened = turns.filter((t) => t.tokens);
  if (tokened.length) {
    const sum = tokened.reduce((a, t) => addUsage(a, t.tokens as TokenUsage), ZERO);
    const cost = tokened.reduce((a, t) => a + (t.costMicroUsd ?? 0), 0);
    const calls = tokened.reduce((a, t) => a + (t.modelCalls ?? 0), 0);
    lines.push(
      "",
      `| Per turn (mean) | input | cached input | cache write (of it 12 h) | output | reasoning | model calls | cost (USD) |`,
      `|---|---|---|---|---|---|---|---|`,
      `| ${tokened.length} turns | ${Math.round(sum.inputTokens / tokened.length)} | ${Math.round(sum.cachedInputTokens / tokened.length)} | ${Math.round(sum.cacheWriteTokens / tokened.length)} (${Math.round((sum.cacheWrite12hTokens ?? 0) / tokened.length)}) | ${Math.round(sum.outputTokens / tokened.length)} | ${Math.round((sum.reasoningTokens ?? 0) / tokened.length)} | ${(calls / tokened.length).toFixed(2)} | ${(cost / 1e6 / tokened.length).toFixed(5)} |`,
      "",
      `Cost per conversation (mean over ${results.length} cases): $${(cost / 1e6 / results.length).toFixed(5)}. Cached input is billed at the registry's cache price, or the input price when the registry has none (overstates).`,
    );
  }
  lines.push("", "| Case | Result | Turns (ms) | Problems |", "|---|---|---|---|");
  for (const r of results) {
    const problems = r.turns.flatMap((t, i) => t.problems.map((p) => `t${i + 1}: ${p}`));
    lines.push(
      `| ${r.critical ? "**" : ""}${r.name}${r.critical ? "**" : ""} | ${r.pass ? "pass" : "FAIL"} | ${r.turns.map((t) => t.ms).join(", ")} | ${problems.join("; ").replace(/\|/gu, "/") || "—"} |`,
    );
  }
  lines.push(...baseline);
  lines.push("", "## Transcripts", "");
  for (const r of results) {
    lines.push(`### ${r.name}`, "");
    for (const t of r.turns) {
      lines.push(
        `**User:** ${t.user}`,
        "",
        `**Majed** (${t.ms} ms${t.tools.length ? `, tools: ${t.tools.map((x) => x.name).join(", ")}` : ""}${t.handoff ? `, handoff: ${t.handoff}` : ""}):`,
        "",
        t.reply || "(no reply)",
        ...(t.cards?.length ? ["", `Cards: ${t.cards.join(" ")}`] : []),
        "",
      );
    }
  }
  return lines.filter((l) => l !== undefined).join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      target: { type: "string", default: "local" },
      case: { type: "string" },
      reasoning: { type: "string", default: "low" },
      model: { type: "string" },
      spec: { type: "string" },
      cache: { type: "string" },
    },
  });
  const files = exportFiles();
  const catalogue = loadCatalogue(files);
  const allowed = allowedLinks(catalogue, files);
  const webhooks = loadWebhooks();
  const built = buildMajedSpec({
    kbId: "kb_01m7gxtgpqh1ytwf9t49xyf1ww",
    webhooks,
    instructions: readFileSync(join(PRIVATE, "majed-v2/instructions.md"), "utf8"),
    catalogueIndex: renderIndex(catalogue),
    reasoning: values.reasoning as "low",
    ...(values.model ? { model: values.model } : {}),
  });

  // The deployed draft, exported from the database, when what runs there is what should be measured.
  const spec = values.spec ? AgentSpec.parse(JSON.parse(readFileSync(values.spec, "utf8"))) : built;

  let target: Target;
  if (values.target === "local") {
    const key = process.env["PLATFORM_OPENAI_API_KEY"];
    if (!key) throw new Error("PLATFORM_OPENAI_API_KEY is not set (the platform's OpenAI key)");
    target = localTarget(spec, platformModels(key, values.cache === "12h" ? "12h" : undefined), webhooks);
  } else if (values.target === "bridge") {
    const url = process.env["MAJED_BRIDGE_URL"];
    const key = process.env["MAJED_BRIDGE_KEY"];
    if (!url || !key) throw new Error("Set MAJED_BRIDGE_URL (…/v1/bridge) and MAJED_BRIDGE_KEY (wk_bridge_…)");
    target = bridgeTarget(url.replace(/\/$/u, ""), key);
  } else if (values.target === "botpress") {
    const id = process.env["BOTPRESS_CHAT_WEBHOOK_ID"];
    if (!id) throw new Error("Set BOTPRESS_CHAT_WEBHOOK_ID (the live bot's Chat integration webhook id)");
    target = botpressTarget(id);
  } else throw new Error(`Unknown target ${values.target}`);

  const today = cairoNow(new Date()).date;
  const tomorrow = cairoNow(new Date(Date.now() + 24 * 3600e3)).date;
  const cases = CASES.filter((c) => !values.case || c.name.toLowerCase().includes(values.case.toLowerCase()));
  const results: CaseRecord[] = [];
  for (const c of cases) {
    const session = await target.start(c.name);
    const turns: TurnRecord[] = [];
    for (const turn of c.turns) {
      let t: Omit<TurnRecord, "user" | "problems">;
      try {
        t = await session.send(turn.user, turnContext(c));
      } catch (err) {
        t = { reply: "", ms: 0, tools: [], error: err instanceof Error ? err.message : String(err) };
      }
      const problems = checkTurn(t, turn.expect, {
        catalogue,
        allowed,
        seesTools: target.seesTools,
        dates: { today, tomorrow },
        progress: c.trainee?.courses.map((x) => x.progress) ?? [],
      });
      turns.push({ ...t, user: turn.user, problems });
      process.stdout.write(problems.length ? "x" : ".");
    }
    results.push({
      name: c.name,
      critical: c.critical === true,
      turns,
      pass: turns.every((t) => t.problems.length === 0),
    });
  }
  process.stdout.write("\n");
  const dir = join(PRIVATE, "majed-v2/reports");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  const liveFile = join(PRIVATE, "migration/majed-instructions.md");
  const live = existsSync(liveFile) ? /````text\n([\s\S]*?)````/u.exec(readFileSync(liveFile, "utf8"))?.[1] : undefined;
  const md = report(
    target.name,
    results,
    `${spec.model.id} (${spec.model.reasoning})`,
    target.name === "botpress" ? [] : baselineEstimate(spec, live),
  );
  writeFileSync(join(dir, `${target.name}-${stamp}.md`), md);
  writeFileSync(join(dir, `${target.name}-${stamp}.json`), JSON.stringify(results, null, 2));
  console.log(md.split("\n## Transcripts")[0]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
