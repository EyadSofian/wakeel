import type { Currency } from "@wakeel/contracts/browser";
import { CURRENCIES } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, useDebounced } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { type FormEvent, useState } from "react";
import { useCreateDeal } from "../../api/crm";
import { useContacts } from "../../api/inbox";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { parseAmount } from "./model";

/** A new deal: a title, whose it is, and optionally what it is worth. It starts in the pipeline's first stage. */
export function CreateDealDialog({
  workspaceId,
  open,
  pipelineId,
  contactId,
  threadId,
  title: initialTitle = "",
  onClose,
  onCreated,
}: {
  workspaceId: string;
  open: boolean;
  pipelineId?: string | undefined;
  contactId?: string | undefined;
  threadId?: string | undefined;
  title?: string | undefined;
  onClose: () => void;
  onCreated?: (dealId: string) => void;
}) {
  const t = useT();
  const create = useCreateDeal(workspaceId);
  const [title, setTitle] = useState(initialTitle);
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed).trim();
  const contacts = useContacts(workspaceId, search);
  const [picked, setPicked] = useState(contactId ?? "");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("EGP");
  const [badAmount, setBadAmount] = useState(false);
  const errors = fieldErrors(create.error);
  const close = () => {
    create.reset();
    setTitle(initialTitle);
    setAmount("");
    setBadAmount(false);
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const minor = amount.trim() ? parseAmount(amount, currency) : undefined;
    if (minor === null) return setBadAmount(true);
    setBadAmount(false);
    create.mutate(
      {
        title,
        contactId: (contactId ?? picked) as never,
        ...(pipelineId ? { pipelineId: pipelineId as never } : {}),
        ...(minor === undefined ? {} : { value: { amountMinor: minor, currency } }),
        ...(threadId ? { sourceThreadId: threadId as never } : {}),
      },
      {
        onSuccess: (deal) => {
          close();
          onCreated?.(deal.id);
        },
      },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={t("crm.create.title")}
      footer={
        <>
          <Button size="large" onClick={close}>
            {t("crm.cancel")}
          </Button>
          <Button
            type="submit"
            form="deal-form"
            variant="primary"
            size="large"
            disabled={create.isPending || !(contactId ?? picked)}
          >
            {t("crm.create.submit")}
          </Button>
        </>
      }
    >
      <form id="deal-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("crm.field.title")} error={errors["title"]}>
          {(p) => <Input {...p} dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        {contactId ? null : (
          <>
            <Field label={t("crm.field.findContact")}>
              {(p) => <Input {...p} dir="auto" value={typed} onChange={(e) => setTyped(e.target.value)} />}
            </Field>
            <Field label={t("crm.field.contact")} error={errors["contactId"]}>
              {(p) => (
                <Select {...p} value={picked} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">{t("crm.field.contactPick")}</option>
                  {contacts.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName}
                      {c.phoneE164 ? ` · ${c.phoneE164}` : ""}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </>
        )}
        <div className="wk-row wk-row--value">
          <Field label={t("crm.field.value")} error={badAmount ? t("crm.field.valueInvalid") : errors["value"]}>
            {(p) => (
              <Input {...p} dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            )}
          </Field>
          <Field label={t("crm.field.currency")}>
            {(p) => (
              <Select {...p} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
