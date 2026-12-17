import type { DeliveryState } from "@wakeel/contracts/browser";
import { Ban, Check, CheckCheck, CircleAlert, Clock } from "lucide-react";
import { useT } from "../../i18n";
import { DELIVERY_LABEL } from "./model";

/** A sent message's state as the tick people know: clock, one tick, two, two in colour when read. The words stay for screen readers. */
export function DeliveryIcon({ state }: { state: DeliveryState }) {
  const t = useT();
  const label = t(DELIVERY_LABEL[state]);
  const icon =
    state === "queued" || state === "sending" ? (
      <Clock className="size-icon" aria-hidden="true" />
    ) : state === "sent" ? (
      <Check className="size-icon" aria-hidden="true" />
    ) : state === "delivered" ? (
      <CheckCheck className="size-icon" aria-hidden="true" />
    ) : state === "read" ? (
      <CheckCheck className="size-icon text-accent-text" aria-hidden="true" />
    ) : state === "cancelled" ? (
      <Ban className="size-icon" aria-hidden="true" />
    ) : (
      <CircleAlert className="size-icon text-error" aria-hidden="true" />
    );
  return (
    <span className="inline-flex items-center gap-1" title={label}>
      {icon}
      <span className={state === "failed" || state === "unknown" ? "text-error" : "sr-only"}>{label}</span>
    </span>
  );
}
