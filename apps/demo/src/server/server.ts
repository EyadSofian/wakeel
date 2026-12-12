import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import { Readable } from "node:stream";
import { AppError, ERRORS, type ErrorCode, type Problem } from "@wakeel/contracts";
import { z } from "zod";
import type { DemoConfig } from "./config";
import type { Limiter } from "./limiter";

/** A visitor's message is short text or a picked button; the Bridge's own limit is 16 KB. */
export const MAX_TEXT = 4_000;
const MAX_BODY_BYTES = 16 * 1024;

/** The ids the page makes up for itself (ADR-061); anything else is refused before the Bridge sees it. */
const LocalId = z.string().regex(/^demo_[A-Za-z0-9_-]{16,64}$/u);
/** Who the page talks as: a customer (the bot's Majed node) or Engosoft's own team (the full agent). */
export const DemoMode = z.enum(["customer", "admin"]);

export const DemoMessage = z.strictObject({
  conversationId: LocalId,
  userId: LocalId,
  mode: DemoMode.optional(),
  message: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("text"), text: z.string().trim().min(1).max(MAX_TEXT) }),
    z.strictObject({
      type: z.literal("postback"),
      value: z.string().min(1).max(2_000),
      label: z.string().min(1).max(200),
    }),
  ]),
});
export type DemoMessage = z.infer<typeof DemoMessage>;

export interface DemoDeps {
  config: DemoConfig;
  limiter: Limiter;
  /** The built page (index.html and assets/); tests pass a fixture folder. */
  staticDir: string;
  fetch: typeof fetch;
  log: (level: "info" | "warn" | "error", message: string, meta?: Record<string, unknown>) => void;
  /** Waits between follow-up polls; tests pass one that does not sleep on real time. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * The Bridge ends an SSE hold after `waitSecondsMax` (55 s) even when the turn is still running, and
 * a slow turn's reply then lands after the stream closed. The page would show nothing, so the server
 * polls the turn (`GET /v1/bridge/turns/:id`) and streams the events it had not sent yet.
 */
const FOLLOW_UP_POLL_MS = 2_000;
const FOLLOW_UP_MAX_MS = 180_000;
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const MIME: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/**
 * Headers on every response: never indexed, never framed, no referrer (the path is the secret),
 * and a CSP that allows only the page's own files and the course images and links it shows.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function send(res: ServerResponse, status: number, body?: string | Buffer, type?: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, ...(type ? { "content-type": type } : {}) });
  res.end(body);
}

function problem(res: ServerResponse, code: ErrorCode, params: Record<string, string | number> = {}): void {
  const error = new AppError(code, params);
  const doc: Problem = {
    type: `about:blank#${code}`,
    title: error.title,
    status: ERRORS[code].status,
    code,
    fix: error.fix,
    requestId: randomUUID(),
  };
  send(res, doc.status, JSON.stringify(doc), "application/problem+json");
}

async function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** The visitor's address: the first X-Forwarded-For hop behind the host's proxy, else the socket. */
export function visitorAddress(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "unknown";
}

/**
 * `GET /try/<token>` serves the page; `POST /try/<token>/api/messages` sends one message to the
 * bot and streams the turn's Bridge events back as SSE. Every other request, and every request with
 * a wrong token, is a bare 404 (ADR-061).
 */
export function createDemoServer(deps: DemoDeps): Server {
  const { config } = deps;
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://demo");
      if (url.pathname === "/healthz") return send(res, 200, '{"status":"ok"}', "application/json");
      if (url.pathname === "/robots.txt") return send(res, 200, "User-agent: *\nDisallow: /\n", "text/plain");
      const match = /^\/try\/([A-Za-z0-9_-]+)(\/.*)?$/u.exec(url.pathname);
      if (!match || !sameToken(match[1] ?? "", config.pathToken)) return send(res, 404);
      const rest = match[2] ?? "";
      if (rest === "") {
        // Relative asset paths need the trailing slash.
        res.writeHead(308, { ...SECURITY_HEADERS, location: `/try/${config.pathToken}/` });
        return res.end();
      }
      if (req.method === "POST" && rest === "/api/messages") return await onMessage(deps, req, res);
      const turn = /^\/api\/turns\/([^/]+)$/u.exec(rest);
      if (req.method === "GET" && turn)
        return await onTurn(deps, req, res, turn[1] ?? "", url.searchParams.get("conversation"));
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 404);
      if (rest === "/" || rest === "/index.html") return await serveIndex(deps, res);
      if (rest.startsWith("/assets/")) return await serveAsset(deps, res, rest);
      return send(res, 404);
    } catch (error) {
      deps.log("error", "Demo request failed", { error: error instanceof Error ? error.message : String(error) });
      if (!res.headersSent) problem(res, "internal_error", { requestId: "demo" });
      else res.end();
    }
  });
}

async function serveIndex(deps: DemoDeps, res: ServerResponse): Promise<void> {
  const html = await readFile(join(deps.staticDir, "index.html"), "utf8");
  // The title is configuration, escaped; the page reads nothing else from the server.
  const title = deps.config.title.replace(/[&<>"']/gu, (c) => `&#${c.charCodeAt(0)};`);
  send(res, 200, html.replaceAll("%DEMO_TITLE%", title), "text/html; charset=utf-8");
}

async function serveAsset(deps: DemoDeps, res: ServerResponse, rest: string): Promise<void> {
  const file = normalize(rest).replace(/^(\.\.[/\\])+/u, "");
  const type = MIME[extname(file)];
  if (!type || file.includes("..")) return send(res, 404);
  try {
    const body = await readFile(join(deps.staticDir, file));
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
    });
    res.end(body);
  } catch {
    send(res, 404);
  }
}

async function onMessage(deps: DemoDeps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!deps.limiter.take(visitorAddress(req))) return problem(res, "rate_limited", { retryAfter: 60 });
  const raw = await readBody(req);
  if (raw === undefined) return problem(res, "payload_too_large", { limit: `${MAX_BODY_BYTES} bytes` });
  let parsed: DemoMessage;
  try {
    parsed = DemoMessage.parse(JSON.parse(raw.toString("utf8")));
  } catch {
    return problem(res, "validation_failed");
  }
  const message = parsed.message.type === "text" ? { type: "text", text: parsed.message.text } : parsed.message;
  const upstream = await deps.fetch(
    `${deps.config.apiUrl}/v1/bridge/conversations/${encodeURIComponent(parsed.conversationId)}/messages`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${deps.config.bridgeKey}`,
        "content-type": "application/json",
        accept: "text/event-stream",
        "idempotency-key": randomUUID(),
      },
      // The mode travels as a user attribute the bot routes on, never as text a visitor could type.
      body: JSON.stringify({
        userId: parsed.userId,
        user: { locale: "ar", ...(parsed.mode ? { attributes: { mode: parsed.mode } } : {}) },
        message,
      }),
    },
  );
  const type = upstream.headers.get("content-type") ?? "";
  if (!upstream.ok || !upstream.body) {
    // The Bridge's own problem passes through, so the page can say what happened; the key never does.
    const text = await upstream.text();
    deps.log("warn", "The Bridge refused a demo message", { status: upstream.status });
    return send(res, upstream.status || 502, text, type.includes("json") ? type : "application/problem+json");
  }
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    "content-type": "text/event-stream; charset=utf-8",
    // ADR-091: no proxy on the way may compress or hold back the stream.
    "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
  });
  const stream = Readable.fromWeb(upstream.body as never);
  let gone = false;
  res.on("close", () => {
    gone = true;
    stream.destroy();
  });

  // Frames pass through as they arrive; each one's id, type and turn are noted for the follow-up.
  const seen = new Set<string>();
  let turnId: string | undefined;
  let completed = false;
  const note = (data: string) => {
    try {
      const event = JSON.parse(data) as { id?: unknown; type?: unknown; turnId?: unknown };
      if (typeof event.id === "string") seen.add(event.id);
      if (typeof event.turnId === "string") turnId = event.turnId;
      if (event.type === "turn.completed") completed = true;
    } catch {
      // Not every frame carries JSON; it still passes through.
    }
  };
  let buffer = "";
  // A multi-byte character (every Arabic letter) can be split across two reads; decoding each read
  // on its own would turn both halves into replacement characters.
  const decoder = new TextDecoder("utf-8");
  try {
    for await (const chunk of stream) {
      buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk as Uint8Array, { stream: true });
      let end = buffer.indexOf("\n\n");
      while (end !== -1) {
        const frame = buffer.slice(0, end + 2);
        buffer = buffer.slice(end + 2);
        for (const line of frame.split("\n")) if (line.startsWith("data:")) note(line.slice(5).trim());
        res.write(frame);
        end = buffer.indexOf("\n\n");
      }
    }
  } catch (error) {
    if (!gone)
      deps.log("warn", "The Bridge stream broke", { error: error instanceof Error ? error.message : String(error) });
  }
  if (buffer && !gone) res.write(buffer);

  if (!completed && turnId && !gone) await followTurn(deps, res, turnId, seen, () => gone);
  res.end();
}

const TurnIdParam = z.string().regex(/^turn_[0-9a-hjkmnp-tv-z]{26}$/u);
/** Polls are cheap and come every two seconds while a phone catches up; they have their own limit. */
const POLLS_PER_MINUTE = 90;
const polls = new Map<string, { minute: number; count: number }>();

/**
 * `GET /try/<token>/api/turns/<turnId>?conversation=<id>`: a turn the page lost its stream for. The
 * Bridge key can read any turn of the bot's connection, so the answer is given only when every stored
 * event belongs to the visitor's own conversation; anything else is a bare 404.
 */
async function onTurn(
  deps: DemoDeps,
  req: IncomingMessage,
  res: ServerResponse,
  turnId: string,
  conversation: string | null,
): Promise<void> {
  if (!TurnIdParam.safeParse(turnId).success || !LocalId.safeParse(conversation).success) return send(res, 404);
  const address = visitorAddress(req);
  const minute = Math.floor(Date.now() / 60_000);
  const window = polls.get(address);
  const count = window && window.minute === minute ? window.count + 1 : 1;
  polls.set(address, { minute, count });
  if (polls.size > 10_000) for (const [k, v] of polls) if (v.minute !== minute) polls.delete(k);
  if (count > POLLS_PER_MINUTE) return problem(res, "rate_limited", { retryAfter: 60 });
  const reply = await deps.fetch(`${deps.config.apiUrl}/v1/bridge/turns/${encodeURIComponent(turnId)}`, {
    headers: { authorization: `Bearer ${deps.config.bridgeKey}`, accept: "application/json" },
  });
  if (!reply.ok) return send(res, 404);
  const body = (await reply.json()) as { status?: unknown; events?: unknown };
  const events = Array.isArray(body.events) ? body.events : [];
  const mine = events.every(
    (e) => (e as { conversation?: { externalId?: unknown } })?.conversation?.externalId === conversation,
  );
  if (!mine) return send(res, 404);
  send(res, 200, JSON.stringify({ status: String(body.status ?? "running"), events }), "application/json");
}

/** Polls a turn the Bridge stopped streaming and writes its unsent events, until it ends or the limit passes. */
async function followTurn(
  deps: DemoDeps,
  res: ServerResponse,
  turnId: string,
  seen: Set<string>,
  gone: () => boolean,
): Promise<void> {
  const sleep = deps.sleep ?? realSleep;
  const started = Date.now();
  while (!gone() && Date.now() - started < FOLLOW_UP_MAX_MS) {
    let turn: { status?: unknown; events?: unknown } | undefined;
    try {
      const reply = await deps.fetch(`${deps.config.apiUrl}/v1/bridge/turns/${encodeURIComponent(turnId)}`, {
        headers: { authorization: `Bearer ${deps.config.bridgeKey}`, accept: "application/json" },
      });
      if (reply.ok) turn = (await reply.json()) as typeof turn;
      else deps.log("warn", "The Bridge refused a turn follow-up", { status: reply.status });
    } catch (error) {
      deps.log("warn", "A turn follow-up failed", { error: error instanceof Error ? error.message : String(error) });
    }
    for (const event of Array.isArray(turn?.events) ? turn.events : []) {
      const { id, type } = (event ?? {}) as { id?: unknown; type?: unknown };
      if (typeof id !== "string" || typeof type !== "string" || seen.has(id)) continue;
      seen.add(id);
      res.write(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`);
    }
    if (turn && turn.status !== "running") return;
    // A comment line keeps proxies from closing a quiet connection; the page's parser skips it.
    res.write(": waiting\n\n");
    await sleep(FOLLOW_UP_POLL_MS);
  }
}
