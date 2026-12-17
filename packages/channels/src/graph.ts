import type { HttpPort, HttpResponse, SendResult } from "./types";

/**
 * Calling Meta's Graph API and reading its errors. WhatsApp, Messenger and Instagram all answer in
 * the same envelope: `{ error: { code, error_subcode, message, error_data: { details } } }`.
 */

export const DEFAULT_GRAPH_VERSION = "v23.0";
export const DEFAULT_GRAPH_HOST = "graph.facebook.com";

interface GraphError {
  code?: number;
  error_subcode?: number;
  type?: string;
  message?: string;
  error_data?: { details?: string };
}

function parseError(text: string): GraphError | undefined {
  try {
    const parsed = JSON.parse(text) as { error?: GraphError };
    return parsed.error;
  } catch {
    return undefined;
  }
}

/**
 * The reasons a customer or builder can act on, by Graph error code (WhatsApp error codes and the
 * common platform ones). Anything not listed is reported with the provider's own message.
 */
const RETRYABLE = new Set([1, 2, 4, 17, 341, 368, 80007, 130429, 131016, 131056, 133016]);
const REASONS: Record<number, { code: string; detail: string }> = {
  190: { code: "token_expired", detail: "The access token expired or was revoked. Reconnect the channel." },
  10: { code: "permission_denied", detail: "The app does not have permission to send this message." },
  200: { code: "permission_denied", detail: "The app does not have permission to send this message." },
  100: { code: "invalid_parameter", detail: "The provider rejected the message format." },
  131047: {
    code: "window_closed",
    detail: "More than 24 hours passed since the customer's last message. Send a template instead.",
  },
  131026: { code: "undeliverable", detail: "The message could not be delivered. The number may not use WhatsApp." },
  131048: { code: "spam_limit", detail: "WhatsApp limited sending because of quality or spam reports." },
  131049: {
    code: "marketing_limit",
    detail: "WhatsApp did not deliver this to keep the customer from too many marketing messages.",
  },
  131051: { code: "unsupported_message", detail: "This kind of message is not supported." },
  131052: { code: "media_download_failed", detail: "The customer's media could not be downloaded." },
  131053: { code: "media_upload_failed", detail: "The media could not be uploaded to WhatsApp." },
  132000: { code: "template_params", detail: "The number of template parameters does not match the template." },
  132001: { code: "template_missing", detail: "The template does not exist in this language." },
  132012: { code: "template_params", detail: "A template parameter has the wrong format." },
  132015: { code: "template_paused", detail: "The template is paused because of quality." },
  132016: { code: "template_disabled", detail: "The template is disabled because of quality." },
  2018278: { code: "window_closed", detail: "The 24-hour messaging window is closed." },
  551: { code: "undeliverable", detail: "The customer is not available to receive messages." },
  10900: { code: "window_closed", detail: "The reply window for this customer is closed." },
};

export function mapGraphFailure(response: HttpResponse): Extract<SendResult, { outcome: "rejected" | "retry_later" }> {
  const error = parseError(response.text);
  const code = error?.code ?? 0;
  const known = REASONS[error?.error_subcode ?? 0] ?? REASONS[code];
  const detail =
    known?.detail ?? error?.error_data?.details ?? error?.message ?? `The provider answered ${response.status}.`;
  if (RETRYABLE.has(code) || response.status === 429 || response.status >= 500) {
    return { outcome: "retry_later", code: known?.code ?? "provider_busy", detail };
  }
  return { outcome: "rejected", code: known?.code ?? "provider_rejected", detail };
}

/** POSTs JSON to the Graph API. A thrown network error means we cannot know it was not delivered. */
export async function graphPost(
  http: HttpPort,
  url: string,
  token: string,
  body: unknown,
  readId: (json: unknown) => string | null,
): Promise<SendResult> {
  let response: HttpResponse;
  try {
    response = await http({
      method: "POST",
      url,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      timeoutMs: 15_000,
    });
  } catch (error) {
    return { outcome: "unknown", detail: error instanceof Error ? error.message : "The request did not complete." };
  }
  if (response.status >= 200 && response.status < 300) {
    let json: unknown = null;
    try {
      json = JSON.parse(response.text);
    } catch {
      // A 2xx with an unreadable body still means the provider accepted it.
    }
    return { outcome: "sent", providerMessageId: readId(json) };
  }
  return mapGraphFailure(response);
}
