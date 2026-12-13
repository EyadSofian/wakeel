import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { type AskForStepUp, withStepUp } from "../api/step-up";

// Loaded the first time an action is refused, not with the shell (ADR-102 §2 budget).
const StepUpDialog = lazy(() => import("./StepUpDialog").then((m) => ({ default: m.StepUpDialog })));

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
      {open ? (
        <Suspense fallback={null}>
          <StepUpDialog onDone={settle} />
        </Suspense>
      ) : null}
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
