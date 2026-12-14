import { Button, Dialog, Field, Input, Select } from "@wakeel/ui";
import { useState } from "react";
import { useExtendTrial, useTerminateTrial } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { type ExtendUnit, extendedEnd, extensionHours } from "../../lib/demo-time";
import { ErrorState } from "../../shell/States";

/**
 * Extend demo and End demo (a demo is a trial, ADR-098), asked the same way from the Subscriptions
 * list and from the workspace's page.
 *
 * Each dialog owns its mutation, so a refusal (a fourth extension, more than 14 days in all, a
 * missing step-up code that was not given) is shown inside the dialog that caused it, in the api's
 * own words, and the dialog stays open to correct it. A missing step-up asks for a code through the
 * shell's gate and repeats the call (ADR-103 §5).
 */

/** Long enough to tell one workspace's demo from another's in a dialog that lists none. */
export interface DemoTarget {
  workspaceId: string;
  workspaceName?: string;
  endsAt: Date;
}

export function ExtendDemoDialog({ demo, onClose }: { demo: DemoTarget; onClose: () => void }) {
  const t = useT();
  const { formatDate } = useLocale();
  const extend = useExtendTrial();
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState<ExtendUnit>("days");
  const hours = extensionHours(amount, unit);
  const when = (d: Date) => formatDate(d, { dateStyle: "medium", timeStyle: "short" });

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={demo.workspaceName ? t("demo.extendTitleFor", { name: demo.workspaceName }) : t("demo.extendTitle")}
      description={t("demo.extendBody")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={extend.isPending || hours === undefined}
            onClick={() =>
              hours !== undefined && extend.mutate({ workspaceId: demo.workspaceId, hours }, { onSuccess: onClose })
            }
          >
            {t("demo.extend")}
          </Button>
        </>
      }
    >
      {extend.error ? <ErrorState error={extend.error} /> : null}
      <div className="grid grid-cols-2 gap-5">
        <Field label={t("demo.amount")} {...(hours === undefined ? { error: t("demo.amountError") } : {})}>
          {(p) => (
            <Input {...p} inputMode="numeric" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </Field>
        <Field label={t("demo.unit")}>
          {(p) => (
            <Select {...p} value={unit} onChange={(e) => setUnit(e.target.value as ExtendUnit)}>
              <option value="days">{t("demo.unit.days")}</option>
              <option value="hours">{t("demo.unit.hours")}</option>
            </Select>
          )}
        </Field>
      </div>
      <dl className="flex flex-col gap-2 rounded-md border border-hairline bg-subtle px-6 py-5 text-body">
        <div className="flex justify-between gap-5">
          <dt className="text-secondary">{t("demo.endsNow")}</dt>
          <dd className="tabular-nums text-primary">{when(demo.endsAt)}</dd>
        </div>
        <div className="flex justify-between gap-5">
          <dt className="text-secondary">{t("demo.endsAfter")}</dt>
          <dd className="font-medium tabular-nums text-primary">
            {hours === undefined ? "—" : when(extendedEnd(demo.endsAt, hours))}
          </dd>
        </div>
      </dl>
    </Dialog>
  );
}

export function EndDemoDialog({ demo, onClose }: { demo: DemoTarget; onClose: () => void }) {
  const t = useT();
  const terminate = useTerminateTrial();
  const [reason, setReason] = useState("");
  const ready = reason.trim().length >= 8;

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={demo.workspaceName ? t("demo.endTitleFor", { name: demo.workspaceName }) : t("demo.endTitle")}
      description={t("demo.endBody")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={terminate.isPending || !ready}
            onClick={() =>
              terminate.mutate({ workspaceId: demo.workspaceId, reason: reason.trim() }, { onSuccess: onClose })
            }
          >
            {t("demo.end")}
          </Button>
        </>
      }
    >
      {terminate.error ? <ErrorState error={terminate.error} /> : null}
      <Field label={t("trial.reason")} help={t("trial.reasonHelp")}>
        {(p) => <Input {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  );
}
