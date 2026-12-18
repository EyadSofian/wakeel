import { z } from "zod";
import type { HttpPort } from "./types";

/**
 * ADR-123 §1: a web chat channel whose desk is a Chatwoot API inbox. The widget's visitor becomes a
 * Chatwoot contact, their messages land in that inbox as `incoming`, and Chatwoot's agent bot (the
 * Wakeelk adapter) and the staff answer there. This module is the only code that talks to that
 * Chatwoot, always through the `HttpPort` (egress in production), with the account token from the
 * channel's secrets.
 */

export const DeskSettings = z.object({
  kind: z.literal("chatwoot"),
  baseUrl: z
    .url({ protocol: /^https$/ })
    .max(500)
    .transform((u) => u.replace(/\/+$/, "")),
  accountId: z.number().int().positive(),
  inboxId: z.number().int().positive(),
});
export type DeskSettings = z.infer<typeof DeskSettings>;

/** A page the visitor's browser reports; data, never identity. */
export interface ReportedPage {
  path: string;
  title?: string;
}

export interface DeskContact {
  /** `site:<sub>` for a verified site identity, `visitor:<id>` for an anonymous visitor. */
  identifier: string;
  name?: string;
  email?: string;
  phone?: string;
  attributes?: Record<string, unknown>;
}

export class DeskError extends Error {
  constructor(
    readonly status: number,
    readonly operation: string,
  ) {
    super(`Chatwoot answered ${status} to ${operation}`);
    this.name = "DeskError";
  }
}

type Json = Record<string, unknown>;
const rec = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export class ChatwootDesk {
  constructor(
    private readonly desk: DeskSettings,
    private readonly token: string,
    private readonly http: HttpPort,
  ) {}

  private async call(method: "GET" | "POST" | "PUT", path: string, operation: string, body?: unknown): Promise<Json> {
    const res = await this.http({
      method,
      url: `${this.desk.baseUrl}/api/v1/accounts/${this.desk.accountId}${path}`,
      headers: { api_access_token: this.token, "content-type": "application/json" },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      timeoutMs: 10_000,
    });
    if (res.status < 200 || res.status >= 300) throw new DeskError(res.status, operation);
    try {
      return rec(JSON.parse(res.text || "{}"));
    } catch {
      return {};
    }
  }

  /** The Chatwoot contact for this visitor: found by identifier (then e-mail), updated, or created. */
  async contactFor(c: DeskContact): Promise<number> {
    const found = await this.find(c);
    if (found) {
      const attributes = c.attributes ? { ...rec(found["custom_attributes"]), ...c.attributes } : undefined;
      const update = {
        ...(c.name ? { name: c.name } : {}),
        ...(c.email ? { email: c.email } : {}),
        ...(c.phone ? { phone_number: c.phone } : {}),
        ...(attributes ? { custom_attributes: attributes } : {}),
      };
      // A failed update keeps the conversation going with the contact as it was.
      if (Object.keys(update).length > 0)
        await this.call("PUT", `/contacts/${num(found["id"])}`, "contact.update", update).catch(() => undefined);
      return num(found["id"]) as number;
    }
    const created = await this.call("POST", "/contacts", "contact.create", {
      inbox_id: this.desk.inboxId,
      identifier: c.identifier,
      name: c.name || "زائر الموقع",
      ...(c.email ? { email: c.email } : {}),
      ...(c.phone ? { phone_number: c.phone } : {}),
      ...(c.attributes ? { custom_attributes: c.attributes } : {}),
    });
    // The documented and the observed response nest the contact differently; accept both.
    const payload = rec(created["payload"]);
    const contact = rec(payload["contact"] ?? (Object.keys(payload).length ? payload : created));
    const id = num(contact["id"]);
    if (id === undefined) throw new DeskError(502, "contact.create");
    return id;
  }

  private async find(c: DeskContact): Promise<Json | undefined> {
    for (const q of [c.identifier, c.email].filter(Boolean) as string[]) {
      const res = await this.call("GET", `/contacts/search?q=${encodeURIComponent(q)}&page=1`, "contact.search");
      const list = arr(res["payload"]).map(rec);
      const hit =
        list.find((x) => str(x["identifier"]) === c.identifier) ??
        (c.email && q === c.email
          ? list.find((x) => str(x["email"]).toLowerCase() === c.email?.toLowerCase())
          : undefined);
      if (hit && num(hit["id"]) !== undefined) return hit;
    }
    return undefined;
  }

  /** The contact's latest unresolved conversation in this inbox, or a new one. */
  async conversationFor(contactId: number): Promise<number> {
    const listed = await this.call("GET", `/contacts/${contactId}/conversations`, "conversation.list");
    const open = arr(listed["payload"])
      .map(rec)
      .filter((x) => num(x["inbox_id"]) === this.desk.inboxId && str(x["status"]) !== "resolved")
      .sort((a, b) => (num(b["created_at"]) ?? 0) - (num(a["created_at"]) ?? 0))[0];
    if (open && num(open["id"]) !== undefined) return num(open["id"]) as number;
    const sourceId = await this.sourceIdFor(contactId);
    const created = await this.call("POST", "/conversations", "conversation.create", {
      source_id: sourceId,
      inbox_id: this.desk.inboxId,
      contact_id: contactId,
    });
    const id = num(created["id"]);
    if (id === undefined) throw new DeskError(502, "conversation.create");
    return id;
  }

  private async sourceIdFor(contactId: number): Promise<string> {
    const shown = rec((await this.call("GET", `/contacts/${contactId}`, "contact.show"))["payload"]);
    const link = arr(shown["contact_inboxes"])
      .map(rec)
      .find((ci) => num(rec(ci["inbox"])["id"]) === this.desk.inboxId);
    if (link && str(link["source_id"])) return str(link["source_id"]);
    const made = await this.call("POST", `/contacts/${contactId}/contact_inboxes`, "contact_inbox.create", {
      inbox_id: this.desk.inboxId,
    });
    const sourceId = str(made["source_id"]) || str(rec(made["payload"])["source_id"]);
    if (!sourceId) throw new DeskError(502, "contact_inbox.create");
    return sourceId;
  }

  async postVisitorMessage(conversationId: number, text: string, page?: ReportedPage): Promise<void> {
    await this.call("POST", `/conversations/${conversationId}/messages`, "message.create", {
      content: text,
      message_type: "incoming",
      ...(page ? { content_attributes: { page } } : {}),
    });
  }

  /** The conversation's latest messages as the widget may show them. */
  async messages(conversationId: number): Promise<WidgetMessage[]> {
    const res = await this.call("GET", `/conversations/${conversationId}/messages`, "message.list");
    return deskMessages(arr(res["payload"]));
  }
}

export interface WidgetCard {
  title: string;
  subtitle?: string;
  imageUrl?: string;
  links: { label: string; url: string }[];
  replies: { label: string; value: string }[];
}

export interface WidgetMessage {
  id: number;
  author: "visitor" | "bot" | "staff";
  staffName?: string;
  text: string;
  cards?: WidgetCard[];
  choices?: { label: string; value: string }[];
  images?: string[];
  files?: { url: string; name: string }[];
  at: number;
}

const httpsUrl = (v: unknown): string | undefined => {
  const s = str(v);
  return /^https:\/\/[^\s]+$/i.test(s) && s.length <= 2048 ? s : undefined;
};
const clip = (v: unknown, max: number) => str(v).slice(0, max);

/**
 * Chatwoot messages → what the widget may show. Private notes and activity lines never leave this
 * function; links and pictures are kept only when they are `https` addresses.
 */
export function deskMessages(raw: readonly unknown[]): WidgetMessage[] {
  const out: WidgetMessage[] = [];
  for (const m of raw.map(rec)) {
    const id = num(m["id"]);
    const type = m["message_type"];
    if (id === undefined || m["private"] === true) continue;
    const incoming = type === 0 || type === "incoming";
    const outgoing = type === 1 || type === "outgoing" || type === 3 || type === "template";
    if (!incoming && !outgoing) continue;
    const sender = rec(m["sender"]);
    const senderType = str(sender["type"]).toLowerCase();
    const author: WidgetMessage["author"] = incoming ? "visitor" : senderType === "user" ? "staff" : "bot";
    const attrs = rec(m["content_attributes"]);
    const msg: WidgetMessage = { id, author, text: clip(m["content"], 8000), at: num(m["created_at"]) ?? 0 };
    if (author === "staff" && str(sender["name"])) msg.staffName = clip(sender["name"], 80);
    if (str(m["content_type"]) === "cards") {
      msg.cards = arr(attrs["items"])
        .map(rec)
        .slice(0, 10)
        .map((it) => {
          const actions = arr(it["actions"]).map(rec);
          const imageUrl = httpsUrl(it["media_url"]);
          const subtitle = clip(it["description"], 300);
          return {
            title: clip(it["title"], 200),
            ...(subtitle ? { subtitle } : {}),
            ...(imageUrl ? { imageUrl } : {}),
            links: actions.flatMap((a) => {
              const url = httpsUrl(a["uri"]);
              return str(a["type"]) === "link" && url ? [{ label: clip(a["text"], 80) || url, url }] : [];
            }),
            replies: actions.flatMap((a) =>
              str(a["type"]) === "postback" && str(a["text"])
                ? [{ label: clip(a["text"], 80), value: clip(a["payload"], 500) || clip(a["text"], 80) }]
                : [],
            ),
          };
        });
    }
    if (str(m["content_type"]) === "input_select") {
      msg.choices = arr(attrs["items"])
        .map(rec)
        .filter((it) => str(it["title"]))
        .slice(0, 10)
        .map((it) => ({ label: clip(it["title"], 80), value: clip(it["value"], 500) || clip(it["title"], 80) }));
    }
    for (const a of [...arr(m["attachments"]), ...(m["attachment"] ? [m["attachment"]] : [])].map(rec)) {
      const url = httpsUrl(a["data_url"]);
      if (!url) continue;
      if (str(a["file_type"]) === "image") msg.images = [...(msg.images ?? []), url];
      else msg.files = [...(msg.files ?? []), { url, name: clip(a["file_name"] ?? a["name"], 120) || "file" }];
    }
    out.push(msg);
  }
  return out.sort((a, b) => a.id - b.id);
}
