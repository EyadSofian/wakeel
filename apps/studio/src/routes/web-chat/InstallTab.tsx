import { Link } from "@tanstack/react-router";
import type { WebChatWidgetView } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, buttonClasses } from "@wakeel/ui";
import { Copy, ExternalLink, KeyRound } from "lucide-react";
import { useState } from "react";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CodeBlock, ShownOnceDialog } from "../connections/parts";
import { useIdentitySecret } from "./api";
import { useWebChatT as useT } from "./copy";
import { embeddedSnippetFor, IDENTITY_EXAMPLES, snippetFor } from "./model";

/**
 * The Deploy page (ADR-124 §3, ADR-125): a link to the chat's own page, the tag to paste (a floating
 * button or the chat inside the page), which sites may open the chat, and how a site with
 * its own sign-in tells the chat who the visitor is (ADR-123 §3), with the secret shown once.
 */
export function InstallTab({ workspaceId, view }: { workspaceId: string; view: WebChatWidgetView }) {
  const t = useT();
  const rotate = useIdentitySecret(workspaceId, view.channelId);
  const [secret, setSecret] = useState<string | undefined>();
  const [layout, setLayout] = useState<"floating" | "embedded">("floating");
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-7">
      <section className="wk-webchat__group" aria-labelledby="webchat-share">
        <h2 id="webchat-share" className="text-title text-primary">
          {t("webChat.install.share")}
        </h2>
        <p className="text-body text-secondary">{t("webChat.install.shareHelp")}</p>
        <span className="flex flex-wrap items-center gap-4">
          <code className="wk-webchat__link" dir="ltr">
            {view.pageUrl}
          </code>
          <Button size="compact" onClick={() => void copy(view.pageUrl)}>
            <Copy className="size-icon" aria-hidden="true" />
            {copied ? t("webChat.install.copied") : t("webChat.install.copyLink")}
          </Button>
          <a
            className={buttonClasses("ghost", "compact")}
            href={view.pageUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink className="size-icon" aria-hidden="true" />
            {t("webChat.install.openPage")}
          </a>
        </span>
      </section>

      <section className="wk-webchat__group" aria-labelledby="webchat-embed">
        <h2 id="webchat-embed" className="text-title text-primary">
          {t("webChat.install.embed")}
        </h2>
        <p className="text-body text-secondary">{t("webChat.install.embedHelp")}</p>
        <div className="wk-webchat__choices">
          {(["floating", "embedded"] as const).map((k) => (
            <button
              key={k}
              type="button"
              className="wk-webchat__choice"
              aria-pressed={layout === k}
              onClick={() => setLayout(k)}
            >
              <span className={`wk-webchat__layout wk-webchat__layout--${k}`} aria-hidden="true">
                <i />
              </span>
              <span className="flex flex-col items-start gap-1">
                <span>{t(k === "floating" ? "webChat.install.floating" : "webChat.install.embedded")}</span>
                <span className="text-small text-secondary">
                  {t(k === "floating" ? "webChat.install.floatingHelp" : "webChat.install.embeddedHelp")}
                </span>
              </span>
            </button>
          ))}
        </div>
        <CodeBlock
          label={t("webChat.install.snippet")}
          code={layout === "floating" ? snippetFor(view.scriptUrl) : embeddedSnippetFor(view.scriptUrl)}
        />
      </section>

      <section className="wk-webchat__group" aria-labelledby="webchat-origins">
        <h2 id="webchat-origins" className="text-title text-primary">
          {t("webChat.install.origins")}
        </h2>
        {view.origins.length === 0 ? (
          // ADR-129: with no list the chat opens on no website, so the owner learns it here, not
          // from a visitor whose chat will not start.
          <Banner tone="warning" title={t("webChat.install.noOrigin")}>
            {t("webChat.install.noOriginHelp")}
          </Banner>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {view.origins.map((o) => (
              <li key={o} dir="ltr">
                <Badge>{o}</Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-small text-secondary">
          {t("webChat.install.originsHelp")}{" "}
          <Link
            to="/w/$workspaceId/settings/integrations"
            params={{ workspaceId }}
            className="text-accent-text underline"
          >
            {t("webChat.install.openChannels")}
          </Link>
        </p>
      </section>

      <section className="wk-webchat__group" aria-labelledby="webchat-identity">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="webchat-identity" className="text-title text-primary">
            {t("webChat.identity.title")}
          </h2>
          <Badge tone={view.hasIdentitySecret ? "success" : undefined}>
            {view.hasIdentitySecret ? t("webChat.identity.on") : t("webChat.identity.off")}
          </Badge>
        </div>
        <p className="text-body text-secondary">{t("webChat.identity.about")}</p>
        <ol className="wk-webchat__steps">
          <li>{t("webChat.identity.step1")}</li>
          <li>{t("webChat.identity.step2")}</li>
          <li>{t("webChat.identity.step3")}</li>
        </ol>
        <p className="text-small text-secondary">{t("webChat.identity.format")}</p>
        <CodeBlock label={t("webChat.identity.node")} code={IDENTITY_EXAMPLES.node} />
        <CodeBlock label={t("webChat.identity.python")} code={IDENTITY_EXAMPLES.python} />
        <CodeBlock label={t("webChat.identity.page")} code={IDENTITY_EXAMPLES.page} />
        <ProblemBanner error={rotate.error} />
        <div>
          <Button
            icon={<KeyRound className="size-icon" strokeWidth={1.5} aria-hidden="true" />}
            disabled={rotate.isPending}
            onClick={() => rotate.mutate(undefined, { onSuccess: (r) => setSecret(r.identitySecret) })}
          >
            {view.hasIdentitySecret ? t("webChat.identity.replace") : t("webChat.identity.create")}
          </Button>
          {view.hasIdentitySecret ? (
            <p className="mt-2 text-small text-secondary">{t("webChat.identity.replaceHelp")}</p>
          ) : null}
        </div>
      </section>

      <ShownOnceDialog
        open={secret !== undefined}
        title={t("webChat.identity.shownTitle")}
        label={t("webChat.identity.secret")}
        value={secret}
        onClose={() => setSecret(undefined)}
      />
    </div>
  );
}
