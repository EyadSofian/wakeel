import { useMutation } from "@tanstack/react-query";
import { Button, Dialog, Field, Input } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { useT } from "../i18n";
import { ErrorState } from "./States";

/**
 * The step-up dialog (ADR-103 §5), in its own chunk: the shell mounts the provider on every
 * screen, and the dialog with its form controls is only needed the moment an action is refused.
 */

const CODE = /^\d{6}$/;

export function StepUpDialog({ onDone }: { onDone: (ok: boolean) => void }) {
  const t = useT();
  const [code, setCode] = useState("");
  const confirm = useMutation({
    mutationFn: (value: string) => api("POST", "/v1/admin/step-up", { code: value }),
    onSuccess: () => onDone(true),
  });
  const ready = CODE.test(code) && !confirm.isPending;
  const submit = () => {
    if (ready) confirm.mutate(code);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onDone(false))}
      title={t("stepUp.title")}
      description={t("stepUp.body")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onDone(false)}>
            {t("state.cancel")}
          </Button>
          <Button type="submit" form="step-up" disabled={!ready}>
            {t("stepUp.confirm")}
          </Button>
        </>
      }
    >
      {confirm.isError ? <ErrorState error={confirm.error} /> : null}
      <form
        id="step-up"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label={t("stepUp.code")} help={t("stepUp.codeHelp")}>
          {(p) => (
            <Input
              {...p}
              // A code is digits in a fixed order whatever the page direction.
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              // The dialog exists to take this one value, and it opens on the person's own action.
              autoFocus
              className="tabular-nums"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
