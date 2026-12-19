import type { WidgetSettings } from "@wakeel/contracts/browser";
import { Field, Input, Select } from "@wakeel/ui";
import { useEffect, useRef, useState } from "react";
import { useWebChatT as useT } from "./copy";
import { ADDRESS_EXAMPLE, SITE_HOST } from "./model";

/** What the builder tries the popup rules on: an address, a title, and who is visiting. */
export interface PreviewPage {
  address: string;
  title: string;
  signedIn: boolean;
}

/** The address as the widget reads it: a full URL gives the host too, a path is on the site itself. */
export function previewLocation(address: string): { host: string; path: string } {
  const value = address.trim();
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return { host: url.host, path: `${url.pathname}${url.search}` };
    } catch {
      return { host: "", path: "/" };
    }
  }
  return { host: "", path: value.startsWith("/") ? value : `/${value}` };
}

/** What the address bar of the drawn browser shows: the page being tried, on the business's site. */
export function shownAddress(address: string): string {
  const { host, path } = previewLocation(address);
  return `${host || SITE_HOST}${path}`;
}

/**
 * The real widget (ADR-124 §3), from `apps/channels`, in a sandboxed frame with no same origin: it
 * can run its script and nothing else. The unsaved settings are posted in on every change; the frame
 * answers with which popups would show on the page being tried.
 */
export function Preview({
  previewUrl,
  settings,
  page,
  onPage,
  show,
  onShow,
  pin,
}: {
  previewUrl: string;
  settings: WidgetSettings;
  page: PreviewPage;
  onPage: (page: PreviewPage) => void;
  show: "popup" | "chat";
  onShow: (show: "popup" | "chat") => void;
  /** The popup open in the editor, held on screen while it is edited. */
  pin: number | undefined;
}) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState<number[] | undefined>();

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const data = e.data as { type?: string; indexes?: unknown };
      if (data?.type === "wakeelk-preview-ready") setReady(true);
      if (data?.type === "wakeelk-preview-visible" && Array.isArray(data.indexes))
        setVisible(data.indexes.filter((i): i is number => typeof i === "number"));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const where = previewLocation(page.address);
    // The frame's origin is opaque (sandboxed), so "*" is the only target that reaches it. The
    // message carries the builder's own unsaved settings, nothing else.
    frame.current?.contentWindow?.postMessage(
      {
        type: "wakeelk-preview",
        settings,
        page: {
          ...where,
          title: page.title,
          signedIn: page.signedIn,
          open: show === "chat",
          ...(show === "popup" && pin !== undefined ? { pin } : {}),
        },
      },
      "*",
    );
  }, [ready, settings, page, show, pin]);

  const count = visible?.length ?? 0;
  return (
    <section className="wk-webchat__preview" aria-labelledby="webchat-preview">
      <div className="flex items-center justify-between gap-4">
        <h2 id="webchat-preview" className="text-title text-primary">
          {t("webChat.preview.title")}
        </h2>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset does not lay out as a flex row of two buttons. */}
        <div className="wk-webchat__switch" role="group" aria-label={t("webChat.preview.show")}>
          {(["popup", "chat"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={show === s} onClick={() => onShow(s)}>
              {t(s === "popup" ? "webChat.preview.popup" : "webChat.preview.chat")}
            </button>
          ))}
        </div>
      </div>
      <p className="text-small text-secondary" aria-live="polite">
        {!ready
          ? t("webChat.preview.loading")
          : settings.popups.length === 0
            ? t("webChat.preview.noPopups")
            : t("webChat.preview.visible", { count, total: settings.popups.length })}
      </p>
      {/* A drawn browser around the frame, so the widget is judged where it will live. */}
      <div className="wk-webchat__stage">
        <div className="wk-webchat__chrome" aria-hidden="true">
          <span className="wk-webchat__dots">
            <i />
            <i />
            <i />
          </span>
          <span className="wk-webchat__url" dir="ltr">
            {shownAddress(page.address)}
          </span>
        </div>
        <div className="wk-webchat__body">
          <iframe
            ref={frame}
            className="wk-webchat__frame"
            title={t("webChat.preview.frame")}
            src={previewUrl}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
          />
        </div>
      </div>
      <details className="wk-webchat__try">
        <summary>{t("webChat.preview.tryPage")}</summary>
        <div className="wk-webchat__trypage">
          <Field label={t("webChat.preview.address")}>
            {(c) => (
              <Input
                {...c}
                dir="ltr"
                value={page.address}
                placeholder={ADDRESS_EXAMPLE}
                onChange={(e) => onPage({ ...page, address: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.preview.pageTitle")}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                value={page.title}
                onChange={(e) => onPage({ ...page, title: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.preview.visitor")}>
            {(c) => (
              <Select
                {...c}
                value={page.signedIn ? "in" : "guest"}
                onChange={(e) => onPage({ ...page, signedIn: e.target.value === "in" })}
              >
                <option value="guest">{t("webChat.who.guests")}</option>
                <option value="in">{t("webChat.who.signedIn")}</option>
              </Select>
            )}
          </Field>
        </div>
      </details>
    </section>
  );
}
