/**
 * Reading a Mailtrap sandbox back (ADR-066 email QA).
 *
 * Only tests use this: it is how an end-to-end check confirms that the message the account
 * lifecycle generated really was delivered, and then redeems the link inside it. Nothing in the
 * application imports it.
 *
 * The API token is held in memory for the life of the call and is sent as a header, so it never
 * reaches a URL, a log line or a test report.
 */

const API = "https://mailtrap.io/api";

export interface MailtrapInboxOptions {
  apiToken: string;
  accountId: string;
  inboxId: string;
  fetch?: typeof globalThis.fetch;
}

export interface SandboxMessage {
  id: number;
  subject: string;
  to: string;
  from: string;
  sentAt: string;
}

export interface SandboxInbox {
  /** Newest first. */
  list(): Promise<SandboxMessage[]>;
  /** The message addressed to `recipient`, waiting for it to arrive. */
  waitFor(recipient: string, options?: { timeoutMs?: number; pollMs?: number }): Promise<SandboxMessage>;
  /** The plain-text body, which is where a link is easiest to read reliably. */
  text(id: number): Promise<string>;
  html(id: number): Promise<string>;
  /** Empties the sandbox, so one run cannot read another run's message. */
  clear(): Promise<void>;
}

export function mailtrapInbox(options: MailtrapInboxOptions): SandboxInbox {
  const doFetch = options.fetch ?? globalThis.fetch;
  const base = `${API}/accounts/${options.accountId}/inboxes/${options.inboxId}`;

  const call = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const response = await doFetch(`${base}${path}`, {
      ...init,
      headers: { "api-token": options.apiToken, accept: "application/json", ...(init.headers ?? {}) },
    });
    if (!response.ok) {
      // The status only. A Mailtrap error body can echo the request it came from.
      throw new Error(`Mailtrap answered ${response.status} for ${path}`);
    }
    return response;
  };

  const list = async (): Promise<SandboxMessage[]> => {
    const raw = (await (await call("/messages")).json()) as {
      id: number;
      subject: string;
      to_email: string;
      from_email: string;
      sent_at: string;
    }[];
    return raw
      .map((m) => ({ id: m.id, subject: m.subject, to: m.to_email, from: m.from_email, sentAt: m.sent_at }))
      .sort((a, b) => b.id - a.id);
  };

  return {
    list,

    async waitFor(recipient, { timeoutMs = 30_000, pollMs = 1_000 } = {}) {
      const deadline = Date.now() + timeoutMs;
      let seen = 0;
      while (Date.now() < deadline) {
        const messages = await list();
        seen = messages.length;
        const match = messages.find((m) => m.to.toLowerCase() === recipient.toLowerCase());
        if (match !== undefined) return match;
        await new Promise((r) => setTimeout(r, pollMs));
      }
      throw new Error(`No message for ${recipient} within ${timeoutMs}ms (${seen} others in the sandbox)`);
    },

    text: async (id) => (await call(`/messages/${id}/body.txt`)).text(),
    html: async (id) => (await call(`/messages/${id}/body.html`)).text(),

    async clear() {
      await call("/clean", { method: "PATCH" });
    },
  };
}

/** Pulls the one-time token out of whatever link the message carried. */
export function tokenFromBody(body: string): string {
  const match = /[?&]token=([^&\s"'<>]+)/.exec(body);
  if (match?.[1] === undefined) throw new Error("No token= parameter in the message body");
  return decodeURIComponent(match[1]);
}
