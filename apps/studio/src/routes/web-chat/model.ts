import {
  canonicalJson,
  MAX_WIDGET_STARTERS,
  type WebChatWidget,
  type WidgetPopup,
  type WidgetSettings,
  widgetSettings,
} from "@wakeel/contracts/browser";

/**
 * "Customise your web chat" (ADR-124 §3): the pure helpers behind the screen. The builder edits a
 * draft that may hold empty fields while they type; `cleanWidget` turns it into what the API saves,
 * and `previewSettings` into what the real widget draws, through the same reader the widget uses.
 */

export type WidgetDraft = WebChatWidget;
export type PopupDraft = WidgetPopup;

export const blankPopup = (): PopupDraft => ({ text: "" });

const str = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t : undefined;
};
const list = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.map(str).filter((s): s is string => s !== undefined);
  return out.length ? out : undefined;
};

function cleanObject(source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string") {
      const s = str(value);
      if (s !== undefined) out[key] = s;
    } else if (Array.isArray(value)) {
      const l = list(value);
      if (l) out[key] = l;
    } else if (typeof value === "boolean") {
      if (value) out[key] = true;
    } else if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
    } else if (value && typeof value === "object") {
      const inner = cleanObject(value as Record<string, unknown>);
      if (Object.keys(inner).length) out[key] = inner;
    }
  }
  return out;
}

/** A popup as saved: trimmed, with empty fields, empty lists and an empty English version left out. */
export function cleanPopup(popup: PopupDraft): PopupDraft {
  const out = cleanObject(popup as unknown as Record<string, unknown>);
  // The text stays even when empty, so the save names the popup that needs words.
  return { ...out, text: str(popup.text) ?? "" } as PopupDraft;
}

/** The draft as the API saves it. */
export function cleanWidget(draft: WidgetDraft): WidgetDraft {
  const { popups, ...rest } = draft;
  const out = cleanObject(rest) as WidgetDraft;
  if (popups?.length) out.popups = popups.map(cleanPopup);
  return out;
}

/** What the real widget draws for this draft, with its own defaults (ADR-124 §3). */
export function previewSettings(draft: WidgetDraft): WidgetSettings {
  return widgetSettings(cleanWidget(draft) as Record<string, unknown>);
}

/** Whether two drafts would save the same widget. */
export const sameWidget = (a: WidgetDraft, b: WidgetDraft) =>
  canonicalJson(cleanWidget(a)) === canonicalJson(cleanWidget(b));

export const clampStarters = (starters: string[]) => starters.slice(0, MAX_WIDGET_STARTERS);

/** A popup's rules in short, for its row in the list. */
export function popupTargets(p: PopupDraft): {
  where: "everywhere" | "pages" | "rules";
  who: "everyone" | "guests" | "signedIn";
  scheduled: boolean;
} {
  const pages = (p.showOn?.length ?? 0) > 0;
  const other = Boolean(p.showOnHome || p.showOnSelector || p.showOnText?.length);
  return {
    where: other ? "rules" : pages ? "pages" : "everywhere",
    who: p.guestOnly ? "guests" : p.loggedInOnly ? "signedIn" : "everyone",
    scheduled: Boolean(p.activeFrom || p.activeUntil),
  };
}

/** The tag a site pastes before `</body>`. */
export const snippetFor = (scriptUrl: string) => `<script src="${scriptUrl}" async></script>`;

/** ADR-125: the chat inside an element of the page instead of a floating button. */
export const EMBED_TARGET = "wakeelk-chat";
export const embeddedSnippetFor = (scriptUrl: string) =>
  `<div id="${EMBED_TARGET}" style="height: 600px"></div>\n<script src="${scriptUrl}" data-target="${EMBED_TARGET}" async></script>`;

/** A site's server signs the visitor (ADR-123 §3). Reference code shown on the Install tab, not run here. */
export const IDENTITY_EXAMPLES = {
  node: `import { createHmac } from "node:crypto";

// On your server, after the visitor signs in. Never in the browser.
export function wakeelkIdentity(user, secret) {
  const payload = Buffer.from(JSON.stringify({
    sub: String(user.id),
    name: user.name,
    email: user.email,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url");
  return payload + "." + createHmac("sha256", secret).update(payload).digest("hex");
}`,
  python: `import base64, hashlib, hmac, json, time

# On your server, after the visitor signs in. Never in the browser.
def wakeelk_identity(user, secret: str) -> str:
    body = json.dumps({"sub": str(user.id), "name": user.name, "email": user.email,
                       "exp": int(time.time()) + 3600}, ensure_ascii=False)
    payload = base64.urlsafe_b64encode(body.encode()).rstrip(b"=").decode()
    return payload + "." + hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()`,
  page: `<script>window.WakeelkChat = { identity: "<token from your server>" };</script>`,
} as const;

/** Seconds as the builder types them, to milliseconds as saved. */
export const toMs = (seconds: string): number | undefined => {
  const n = Number(seconds);
  return seconds.trim() !== "" && Number.isFinite(n) ? Math.round(n * 1000) : undefined;
};

export {
  DEFAULT_POPUP_DELAY_MS,
  DEFAULT_POPUP_ROTATE_MS,
  DEFAULT_WIDGET_ACCENT,
  DEFAULT_WIDGET_COLOR,
} from "@wakeel/contracts/browser";

/** Not copy: a URL scheme, a CSS selector and an address read the same in every language. */
export const URL_PLACEHOLDER = "https://";
export const SELECTOR_EXAMPLE = ".course-page";
export const ADDRESS_EXAMPLE = "/courses/revit";
/** The site the preview's drawn address bar names when the address tried is only a path. */
export const SITE_HOST = "your-site.com";
