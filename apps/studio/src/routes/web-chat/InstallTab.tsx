import type { WebChatWidgetView } from "@wakeel/contracts/browser";
import { Badge, Button } from "@wakeel/ui";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CodeBlock, ShownOnceDialog } from "../connections/parts";
import { useIdentitySecret } from "./api";
import { useWebChatT as useT } from "./copy";
import { IDENTITY_EXAMPLES, snippetFor } from "./model";

/**
 * The Install tab (ADR-124 §3): the tag to paste, which sites may open the chat, and how a site with
 * its own sign-in tells the chat who the visitor is (ADR-123 §3), with the secret shown once.
 */
export function InstallTab({ workspaceId, view }: { workspaceId: string; view: WebChatWidgetView }) {
  const t = useT();
  const rotate = useIdentitySecret(workspaceId, view.channelId);
  const [secret, setSecret] = useState<string | undefined>();

  return (
    <div className="flex flex-col gap-7">
      <section className="wk-webchat__group" aria-labelledby="webchat-embed">
        <h2 id="webchat-embed" className="text-title text-primary">
          {t("webChat.install.embed")}
        </h2>
        <p className="text-body text-secondary">{t("webChat.install.embedHelp")}</p>
        <CodeBlock label={t("webChat.install.snippet")} code={snippetFor(view.scriptUrl)} />
      </section>

      <section className="wk-webchat__group" aria-labelledby="webchat-origins">
        <h2 id="webchat-origins" className="text-title text-primary">
          {t("webChat.install.origins")}
        </h2>
        {view.origins.length === 0 ? (
          <p className="text-body text-secondary">{t("webChat.install.anyOrigin")}</p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {view.origins.map((o) => (
              <li key={o} dir="ltr">
                <Badge>{o}</Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-small text-secondary">{t("webChat.install.originsHelp")}</p>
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
