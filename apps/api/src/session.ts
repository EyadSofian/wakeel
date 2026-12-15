import type { AuthService, RequestContext, SessionView } from "@wakeel/auth";
import { CSRF_HEADER } from "@wakeel/auth";
import { AppError } from "@wakeel/contracts";
import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Cookie sessions for the Studio API (ADR-012, threat T7).
 *
 * - Every request that changes something and carries a session cookie needs `X-CSRF-Token`.
 * - Sign-in and sign-up have no session yet, so they must come from the Studio's origin.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requestContext(request: FastifyRequest): RequestContext {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) for (const v of value) headers.append(name, v);
  }
  return { headers, ip: request.ip };
}

/** Hostnames that all mean "this machine". */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Cached per configured origin: the set is the same for the life of the process. */
const originCache = new Map<string, ReadonlySet<string>>();

/**
 * The origins that count as the Studio.
 *
 * One configured origin, with a single exception: when that origin is **itself** loopback,
 * `localhost` and `127.0.0.1` are accepted interchangeably. They are the same server on the same
 * machine, and a developer who opens the other spelling got `csrf_failed` on every mutation with
 * nothing on screen to say why.
 *
 * The exception cannot widen anything that matters. It is keyed on the configured value, so a
 * deployment configured with a public host accepts that host and nothing else -- no loopback, no
 * second port, no second scheme. Only the hostname is swapped; scheme and port must still match,
 * because a different port is a different server.
 */
export function studioOrigins(studioOrigin: string): ReadonlySet<string> {
  const cached = originCache.get(studioOrigin);
  if (cached !== undefined) return cached;

  const allowed = new Set([studioOrigin]);
  try {
    const url = new URL(studioOrigin);
    if (LOOPBACK.has(url.hostname)) {
      for (const host of ["localhost", "127.0.0.1"]) {
        const alias = new URL(studioOrigin);
        alias.hostname = host;
        allowed.add(alias.origin);
      }
    }
  } catch {
    // Not a URL. Whatever configuration holds is compared literally, rather than throwing here or
    // falling open.
  }

  originCache.set(studioOrigin, allowed);
  return allowed;
}

/** Rejects a browser request from any origin but the Studio's. */
export function requireStudioOrigin(request: FastifyRequest, studioOrigin: string): void {
  const origin = request.headers.origin;
  if (origin === undefined || !studioOrigins(studioOrigin).has(origin)) throw new AppError("csrf_failed");
}

/**
 * The signed-in session, or `unauthenticated`. On a mutation, also checks the CSRF token and the
 * origin. Forwards a refreshed session cookie when better-auth issues one.
 */
export async function requireSession(
  auth: AuthService,
  studioOrigin: string,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<SessionView> {
  const { value: session, setCookie } = await auth.getSession(requestContext(request));
  if (setCookie.length > 0) reply.header("set-cookie", setCookie);
  if (!session) throw new AppError("unauthenticated");
  if (!SAFE_METHODS.has(request.method)) {
    const origin = request.headers.origin;
    // Same set as requireStudioOrigin, so a mutation does not fail from a spelling that sign-in
    // accepted. An absent Origin is still allowed here: that is a non-browser caller, which the
    // CSRF token below is what actually guards.
    if (origin !== undefined && !studioOrigins(studioOrigin).has(origin)) throw new AppError("csrf_failed");
    const token = request.headers[CSRF_HEADER];
    if (!auth.verifyCsrf(session, typeof token === "string" ? token : undefined)) throw new AppError("csrf_failed");
  }
  return session;
}
