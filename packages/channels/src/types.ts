import type { ChannelKind, InboxMessageKind, Json } from "@wakeel/contracts";

/**
 * The one contract every channel kind implements (ADR-114 §1). A driver never touches the database
 * and never reads a clock or a secret store: it is handed the raw request, the channel's opened
 * secrets and settings, and an `HttpPort`, and returns plain values. That keeps it testable with
 * recorded payloads and no network, and keeps the inbox core free of any `if (kind === …)`.
 */

export type Secrets = Readonly<Record<string, string>>;
export type Settings = Readonly<Record<string, Json>>;

export interface RawRequest {
  method: string;
  rawBody: string;
  headers: Readonly<Record<string, string | undefined>>;
  query: Readonly<Record<string, string | undefined>>;
}

export type VerifyResult = { ok: true } | { ok: false; code: "channel_signature_invalid" | "channel_unavailable" };

export interface ParsedCustomer {
  externalId: string;
  bsuid?: string;
  phone?: string;
  username?: string;
  email?: string;
  name?: string;
}

export interface ParsedAttachment {
  fileName?: string;
  mimeType: string;
  sizeBytes?: number;
  /** The provider's media id, to be fetched while its link is still valid. */
  providerMediaId?: string;
  /** A direct link, when the provider sends one. */
  url?: string;
}

export interface ParsedInbound {
  from: ParsedCustomer;
  message: {
    providerMessageId: string;
    kind: InboxMessageKind;
    body: string | null;
    payload: Record<string, Json>;
    replyToProviderId?: string;
    sentAt: Date;
    attachments: ParsedAttachment[];
  };
}

export type ParsedDelivery = "sent" | "delivered" | "read" | "failed";

export interface ParsedStatus {
  providerMessageId: string;
  state: ParsedDelivery;
  at: Date;
  errorCode?: string;
  errorDetail?: string;
}

/** Everything before `watermark` that we sent to `customerExternalId` has been read (Messenger, Instagram). */
export interface ParsedReadWatermark {
  customerExternalId: string;
  watermark: Date;
}

/** A message the business sent from outside Wakeelk (a Business App echo): stored, never re-sent. */
export interface ParsedEcho {
  to: ParsedCustomer;
  message: ParsedInbound["message"];
}

export interface ParsedBatch {
  messages: ParsedInbound[];
  statuses: ParsedStatus[];
  readWatermarks: ParsedReadWatermark[];
  echoes: ParsedEcho[];
}

export const emptyBatch = (): ParsedBatch => ({ messages: [], statuses: [], readWatermarks: [], echoes: [] });

export interface OutboundCommand {
  /** The customer's provider-side address: wa_id, PSID, IGSID, visitor id. */
  to: string;
  /** Idempotency for providers that support it; always unique per send attempt group. */
  clientKey: string;
  kind: "text" | "image" | "video" | "audio" | "file" | "location" | "template";
  body: string;
  media?: { url: string; name?: string; mime?: string };
  location?: { latitude: number; longitude: number; title?: string };
  /** Quick replies a channel with buttons may show; the text already lists them. */
  options?: { label: string; value: string }[];
  /** Messenger and Instagram: a human sends outside the 24 h window under the HUMAN_AGENT tag. */
  humanAgentTag?: boolean;
  /** `names` is set for a template with named values, in the order of `params`. */
  template?: { name: string; language: string; params: string[]; names?: string[] };
  /** The message this replies to, when the provider can quote it. */
  replyToProviderId?: string;
  /** Our own message id, so a polling client (web chat) can refer to it. */
  messageId: string;
}

export type SendResult =
  | { outcome: "sent"; providerMessageId: string | null }
  | { outcome: "rejected"; code: string; detail: string }
  | { outcome: "retry_later"; code: string; detail: string }
  | { outcome: "unknown"; detail: string };

export interface HttpRequest {
  method: "GET" | "POST" | "PUT";
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Readonly<Record<string, string>>;
  text: string;
}

/**
 * The only way a driver reaches the network. Production wires it to `apps/egress`; a thrown error
 * means the request may or may not have reached the provider (the driver reports `unknown`).
 */
export type HttpPort = (request: HttpRequest) => Promise<HttpResponse>;

/** Downloads bytes from a provider, through egress like every other call (ADR-133 §1). */
export type DownloadPort = (request: {
  url: string;
  headers?: Record<string, string>;
}) => Promise<{ status: number; mimeType: string | null; bytes: Uint8Array }>;

/** The file is larger than a download may be. */
export class DownloadTooLarge extends Error {
  constructor() {
    super("the file is larger than the download limit");
    this.name = "DownloadTooLarge";
  }
}

export type MediaResult =
  | { ok: true; bytes: Uint8Array; mimeType: string | null }
  | {
      ok: false;
      code: "too_large" | "expired" | "not_configured" | "unavailable";
      /** Trying again later may work. */
      retry: boolean;
    };

/** A template as the provider describes it, before Wakeelk decides whether it can send it. */
export interface ProviderTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  named: boolean;
  components: Record<string, unknown>[];
}

export type TemplatesResult =
  | { ok: true; templates: ProviderTemplate[] }
  | { ok: false; code: "not_configured" | "refused" | "unavailable"; detail: string };

export interface DriverContext {
  secrets: Secrets;
  settings: Settings;
  http: HttpPort;
}

export interface HealthResult {
  health: "healthy" | "warning" | "error";
  detail: string | null;
}

export interface ChannelDriver {
  readonly kind: ChannelKind;
  /** Checks the signature or token of an inbound request on its raw body. */
  verify(request: RawRequest, ctx: Pick<DriverContext, "secrets" | "settings">): VerifyResult;
  /** A provider's GET handshake (Meta's hub challenge). Returns the text to answer with, or null. */
  handshake?(request: RawRequest, ctx: Pick<DriverContext, "secrets" | "settings">): string | null;
  parse(request: RawRequest, ctx: Pick<DriverContext, "secrets" | "settings">): ParsedBatch;
  send(command: OutboundCommand, ctx: DriverContext): Promise<SendResult>;
  health?(ctx: DriverContext): Promise<HealthResult>;
  /** Fetches a customer's file by the provider's media id. Drivers whose files are plain links omit it. */
  fetchMedia?(mediaId: string, ctx: DriverContext & { download: DownloadPort }): Promise<MediaResult>;
  /** The approved message templates of the account (WhatsApp). */
  listTemplates?(ctx: DriverContext): Promise<TemplatesResult>;
}
