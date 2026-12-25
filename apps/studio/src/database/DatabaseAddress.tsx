import { Button } from "@wakeel/ui";
import { useState } from "react";
import { useIntegrations } from "../api/integrations";
import { useDatabaseT } from "./copy";

/** The one address our queries come from, for the customer's firewall (ADR-137 §1). */
export function DatabaseAddress({ workspaceId }: { workspaceId: string }) {
  const t = useDatabaseT();
  const list = useIntegrations(workspaceId);
  const [copied, setCopied] = useState(false);
  const address = list.data?.pages[0]?.outboundAddress;
  if (!list.data) return null;
  if (!address) return <p className="mt-2 text-small text-secondary">{t("database.address.unknown")}</p>;
  return (
    <div className="mt-3 flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-small text-secondary">{t("database.address")}</span>
        <bdi dir="ltr" className="font-mono text-code text-primary" data-testid="outbound-address">
          {address}
        </bdi>
        <Button onClick={() => void navigator.clipboard?.writeText(address).then(() => setCopied(true))}>
          <span aria-live="polite">{t(copied ? "database.address.copied" : "database.address.copy")}</span>
        </Button>
      </div>
      <p className="m-0 text-small text-secondary">{t("database.address.help")}</p>
    </div>
  );
}
