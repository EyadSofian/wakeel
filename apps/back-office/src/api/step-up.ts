import { isCode } from "@wakeel/web/api";

/**
 * Asks the administrator for a code from their authenticator. Resolves true once the api has
 * accepted one for this session, false when they cancel.
 */
export type AskForStepUp = () => Promise<boolean>;

/**
 * Runs a Back Office mutation, and when the api refuses it with `admin_step_up_required`
 * (ADR-103 §5) asks for a code and repeats it once.
 *
 * Once only: if the repeat is refused again, that is reported, not looped on. Nothing here decides
 * anything: the api checks the step-up on every destructive request, so skipping this would only
 * mean the refusal is shown instead of the dialog.
 */
export async function withStepUp<T>(run: () => Promise<T>, ask: AskForStepUp): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isCode(error, "admin_step_up_required")) throw error;
    if (!(await ask())) throw error;
    return run();
  }
}
