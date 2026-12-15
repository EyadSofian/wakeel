// The header's pause and resume button, and the banner a connection shows once the server turned it off.
import type { StudioConnection } from "@wakeel/contracts/browser";
import { Banner, Button } from "@wakeel/ui";
import { useUpdateConnection } from "../../../api/connections";
import { useLocale, useT } from "../../../i18n";
import { describeError } from "../model";
import type { Ids } from "./shared";

export function PauseButton({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const t = useT();
  const update = useUpdateConnection(ids.workspaceId, ids.botId, ids.connectionId);
  if (c.status === "disabled") return null;
  return (
    <Button
      disabled={update.isPending}
      onClick={() => update.mutate({ status: c.status === "active" ? "paused" : "active" })}
    >
      {c.status === "active" ? t("connections.pause") : t("connections.resume")}
    </Button>
  );
}

export function DisabledBanner({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const { t, locale } = useLocale();
  const update = useUpdateConnection(ids.workspaceId, ids.botId, ids.connectionId);
  const problem = describeError("connection_disabled", t, locale);
  return (
    <Banner tone="error" title={problem?.title ?? t("connections.disabled.fallbackTitle")}>
      <span className="flex flex-col items-start gap-4">
        <span>
          {t("connections.disabled.count", { count: c.consecutiveDead })} {problem?.fix}
        </span>
        <Button disabled={update.isPending} onClick={() => update.mutate({ status: "active" })}>
          {t("connections.turnBackOn")}
        </Button>
      </span>
    </Banner>
  );
}
