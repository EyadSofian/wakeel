import { AppError } from "@wakeel/contracts";

/**
 * Transactional email for the account lifecycle (ADR-066 WP4): verification and password reset.
 *
 * The port is deliberately small and provider-free. Resend is the first implementation, but
 * nothing above this file knows that, so swapping providers is one factory call. The address is
 * always one of ours — a user's own address, never a tenant-supplied URL — so this sends directly
 * rather than through `apps/egress`, which exists to contain tenant-controlled destinations.
 */

export interface EmailMessage {
  /** A single recipient. Nothing in the account lifecycle ever writes to more than one person. */
  to: string;
  subject: string;
  html: string;
  /** Always sent alongside the HTML: some clients refuse HTML, and spam filters expect both. */
  text: string;
}

export interface EmailTransport {
  /** Identifies the implementation in logs and in the readiness report. Never a secret. */
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/** Whether this deployment can actually send. Reported rather than discovered on first failure. */
export type EmailReadiness = { ready: true; transport: string } | { ready: false; transport: string; reason: string };

export interface EmailService extends EmailTransport {
  readiness(): EmailReadiness;
}

/**
 * The transport used when no provider is configured. It refuses loudly rather than pretending to
 * send, so a deployment missing its key fails visibly in development instead of silently dropping
 * password resets in production.
 */
export function unconfiguredEmail(reason: string): EmailService {
  return {
    name: "unconfigured",
    readiness: () => ({ ready: false, transport: "unconfigured", reason }),
    send: () => Promise.reject(new AppError("email_not_configured", {}, { detail: reason })),
  };
}

/**
 * Collects messages instead of sending them. For tests and for local development, where sending
 * real mail to a real inbox is both slow and a way to leak test addresses into a provider.
 */
export function memoryEmail(): EmailService & { readonly sent: readonly EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    name: "memory",
    sent,
    readiness: () => ({ ready: true, transport: "memory" }),
    send: (message) => {
      sent.push(message);
      return Promise.resolve();
    },
  };
}

export interface ResendOptions {
  apiKey: string;
  /** RFC 5322 sender, for example `Wakeelk <no-reply@wakeelk.org>`. */
  from: string;
  replyTo?: string;
  /** Injected so tests never reach the network. */
  fetch?: typeof globalThis.fetch;
  /** Attempts for a failure that may be transient. 1 means no retry. */
  attempts?: number;
  /** Milliseconds to wait between attempts; injected so tests do not sleep on real time. */
  wait?: (ms: number) => Promise<void>;
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const RETRY_BASE_MS = 250;

/** 429 and 5xx are worth another attempt; a 4xx is our mistake and will fail again identically. */
const worthRetrying = (status: number) => status === 429 || status >= 500;

export function resendEmail(options: ResendOptions): EmailService {
  const doFetch = options.fetch ?? globalThis.fetch;
  const attempts = Math.max(1, options.attempts ?? 3);
  const wait = options.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  return {
    name: "resend",
    readiness: () => ({ ready: true, transport: "resend" }),
    async send(message) {
      let lastStatus = 0;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        let response: Response;
        try {
          response = await doFetch(RESEND_ENDPOINT, {
            method: "POST",
            headers: {
              // The key is a header and never appears in a log line, a URL or an error detail.
              authorization: `Bearer ${options.apiKey}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              from: options.from,
              to: [message.to],
              subject: message.subject,
              html: message.html,
              text: message.text,
              ...(options.replyTo === undefined ? {} : { reply_to: options.replyTo }),
            }),
          });
        } catch {
          // The network itself failed. The cause is dropped on purpose: a fetch error can quote the
          // request, headers included, and that is where the API key lives.
          if (attempt === attempts) {
            throw new AppError("email_send_failed", {}, { detail: "The email provider could not be reached." });
          }
          await wait(RETRY_BASE_MS * attempt);
          continue;
        }

        if (response.ok) return;
        lastStatus = response.status;
        if (!worthRetrying(response.status) || attempt === attempts) break;
        await wait(RETRY_BASE_MS * attempt);
      }
      // The provider's own body may quote the request, so only the status is reported onwards.
      throw new AppError("email_send_failed", {}, { detail: `The email provider answered ${lastStatus}.` });
    },
  };
}

export interface EmailConfig {
  resendApiKey?: string | undefined;
  from?: string | undefined;
  replyTo?: string | undefined;
}

/**
 * Chooses a transport from configuration. Missing settings produce an unconfigured service that
 * reports why, never a silent no-op.
 */
export function createEmailService(config: EmailConfig, overrides: Partial<ResendOptions> = {}): EmailService {
  if (config.resendApiKey === undefined || config.resendApiKey === "") {
    return unconfiguredEmail("RESEND_API_KEY is not set.");
  }
  if (config.from === undefined || config.from === "") {
    return unconfiguredEmail("AUTH_EMAIL_FROM is not set.");
  }
  return resendEmail({
    apiKey: config.resendApiKey,
    from: config.from,
    ...(config.replyTo === undefined ? {} : { replyTo: config.replyTo }),
    ...overrides,
  });
}
