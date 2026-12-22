import { AppError, ERRORS, type ErrorCode, Problem } from "@wakeel/contracts";

/** The customer's mail server, as the gateway needs it (ADR-130 §1). */
export interface MailServer {
  host: string;
  port: 465 | 587;
  username: string;
  password: string;
}

export interface MailMessage {
  from: { email: string; name?: string };
  to: string[];
  subject: string;
  text: string;
  html: string;
  attachment?: { fileName: string; contentType: "application/msword"; content: string };
  invite?: string;
}

/** Sends through `apps/egress` (CLAUDE.md §9). Without a message it only checks the sign-in. */
export type MailPort = (server: MailServer, message?: MailMessage) => Promise<{ accepted: number; rejected: number }>;

/** Failures the gateway raises only when nothing was sent, so the same message may be tried again. */
const NOT_SENT: ReadonlySet<string> = new Set([
  "fetch_blocked",
  "fetch_failed",
  "rate_limited",
  "validation_failed",
  "mail_login_rejected",
  "mail_rejected",
]);
export const mailNotSent = (error: unknown): boolean => error instanceof AppError && NOT_SENT.has(error.code);

export function egressMailPort(options: {
  egressUrl: string;
  egressToken: string;
  workspaceId: string;
  fetchImpl?: typeof fetch;
}): MailPort {
  const doFetch = options.fetchImpl ?? fetch;
  return async (server, message) => {
    let response: Response;
    try {
      response = await doFetch(new URL("/v1/mail", options.egressUrl), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
        body: JSON.stringify({ workspaceId: options.workspaceId, server, ...(message ? { message } : {}) }),
        // A little longer than the gateway's own limit, so its answer is what the caller sees.
        signal: AbortSignal.timeout(25_000),
      });
    } catch (cause) {
      // The gateway may have been cut off after it sent the message.
      throw new AppError(
        message ? "connector_write_uncertain" : "integration_unreachable",
        { provider: "E-mail" },
        { cause },
      );
    }
    const body: unknown = await response.json().catch(() => undefined);
    if (response.status !== 200) {
      const problem = Problem.safeParse(body);
      const code = problem.success && problem.data.code in ERRORS ? (problem.data.code as ErrorCode) : undefined;
      if (code && (NOT_SENT.has(code) || code === "connector_write_uncertain"))
        throw new AppError(code, {
          host: server.host,
          message: "the mail server could not be reached",
          retryAfter: 60,
        });
      throw new AppError(message ? "connector_write_uncertain" : "integration_unreachable", { provider: "E-mail" });
    }
    const { accepted = 0, rejected = 0 } = (body ?? {}) as { accepted?: number; rejected?: number };
    return { accepted, rejected };
  };
}
