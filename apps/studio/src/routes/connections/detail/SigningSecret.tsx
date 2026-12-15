// The webhook signing secret: its current and previous values, rotating it and finishing the rotation.
import type { StudioConnection } from "@wakeel/contracts/browser";
import { Button } from "@wakeel/ui";
import { useFinishRotation, useRotateSecret } from "../../../api/connections";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { ShownOnceDialog } from "../parts";
import { type Ids, Section } from "./shared";

/** Code, not copy: the same in every locale. */
const SECRET_PREFIX = "whsec_";

export function SigningSecret({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const t = useT();
  const rotate = useRotateSecret(ids.workspaceId, ids.botId, ids.connectionId);
  const finish = useFinishRotation(ids.workspaceId, ids.botId, ids.connectionId);
  const rotating = c.signingSecrets.length > 1;
  return (
    <Section
      title={t("connections.secret.title")}
      description={t("connections.secret.description")}
      actions={
        <span className="flex gap-4">
          {rotating ? (
            <Button disabled={finish.isPending} onClick={() => finish.mutate()}>
              {t("connections.secret.finish")}
            </Button>
          ) : null}
          <Button disabled={rotate.isPending} onClick={() => rotate.mutate()}>
            {t("connections.secret.rotate")}
          </Button>
        </span>
      }
    >
      {rotate.isError ? <ProblemBanner error={rotate.error} /> : null}
      {finish.isError ? <ProblemBanner error={finish.error} /> : null}
      <ul className="flex flex-col gap-3">
        {c.signingSecrets.map((s, i) => (
          <li key={s.last4} className="flex items-center gap-4">
            <code dir="ltr" className="font-mono text-code-small text-primary">
              {SECRET_PREFIX}…{s.last4}
            </code>
            <span className="text-small text-secondary">
              {i === 0 ? t("connections.secret.current") : t("connections.secret.previous")}
            </span>
          </li>
        ))}
      </ul>
      {rotating ? <p className="text-body text-secondary">{t("connections.secret.rotating")}</p> : null}
      <ShownOnceDialog
        open={rotate.data !== undefined}
        title={t("connections.secret.copyNew")}
        label={t("connections.secret.title")}
        value={rotate.data?.signingSecret}
        onClose={() => rotate.reset()}
      />
    </Section>
  );
}
