import { useMutation } from "@tanstack/react-query";
import { Button, Dialog, Field, Input } from "@wakeel/ui";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import { api } from "../api/client";
import { type AskForStepUp, withStepUp } from "../api/step-up";
import { useT } from "../i18n";
import { ErrorState } from "./States";

/**
 * Step-up in the Back Office (ADR-103 §5).
 *
 * One provider in the shell owns one dialog. A mutation that the api refuses with
 * `admin_step_up_required` asks it for a code; the dialog sends the code to `/v1/admin/step-up` and,
 * once the api accepts it, the mutation is repeated. The server decides everything: this only
 * turns a refusal into a question instead of an error.
 */

/** Without a provider (a test, a screen rendered alone) a refusal is shown as it is. */
const StepUpContext = createContext<AskForStepUp>(async () => false);

const CODE = /^\d{6}$/;

export function StepUpProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // The promises of everyone waiting: two mutations refused at once share one dialog and one code.
  const waiting = useRef<((ok: boolean) => void)[]>([]);

  const ask = useCallback<AskForStepUp>(
    () =>
      new Promise<boolean>((resolve) => {
        waiting.current.push(resolve);
        setOpen(true);
      }),
    [],
  );

  const settle = useCallback((ok: boolean) => {
    for (const resolve of waiting.current.splice(0)) resolve(ok);
    setOpen(false);
  }, []);

  return (
    <StepUpContext.Provider value={ask}>
      {children}
      {open ? <StepUpDialog onDone={settle} /> : null}
    </StepUpContext.Provider>
  );
}

/** Wraps a mutation function so a missing step-up asks for a code and tries once more. */
export function useStepUpGate(): <T>(run: () => Promise<T>) => Promise<T> {
  const ask = useContext(StepUpContext);
  return useMemo(
    () =>
      <T,>(run: () => Promise<T>) =>
        withStepUp(run, ask),
    [ask],
  );
}

function StepUpDialog({ onDone }: { onDone: (ok: boolean) => void }) {
  const t = useT();
  const [code, setCode] = useState("");
  const confirm = useMutation({
    mutationFn: (value: string) => api.post("/v1/admin/step-up", { code: value }),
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
              // The dialog exists to take this one value; Radix also moves focus into it.
              // biome-ignore lint/a11y/noAutofocus: the dialog's only field, opened by the person's own action.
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
