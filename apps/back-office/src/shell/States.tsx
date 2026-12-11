import { Button } from "@wakeel/ui";
import type { ReactNode } from "react";
import { ApiError } from "../api/client";
import { useT } from "../i18n";

/**
 * The four states every screen has (design system: no screen ships without them).
 *
 * They live together because the alternative is each screen inventing its own, which is how a
 * product ends up with four spellings of "that did not load".
 */

export function Loading() {
  const t = useT();
  // `aria-busy` with polite live text, so a screen reader is told once rather than on every row.
  return (
    <p className="text-body text-secondary" role="status" aria-busy="true">
      {t("state.loading")}
    </p>
  );
}

/**
 * An error, as the api described it.
 *
 * The api's own `title` and `fix` are shown rather than a local paraphrase: they are written to be
 * read (CLAUDE.md §6), and inventing a second wording here would mean two places to keep true.
 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const problem = error instanceof ApiError ? error.problem : undefined;
  return (
    <div className="flex flex-col gap-3" role="alert">
      <p className="text-body font-medium">{problem?.title ?? t("state.errorTitle")}</p>
      {problem?.fix === undefined ? null : (
        <p className="text-body text-secondary" dir="auto">
          {problem.fix}
        </p>
      )}
      {problem?.requestId === undefined ? null : <p className="text-micro text-tertiary bo-num">{problem.requestId}</p>}
      {onRetry === undefined ? null : (
        <div>
          <Button type="button" variant="secondary" onClick={onRetry}>
            {t("state.retry")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <p className="text-body text-secondary" dir="auto">
      {children ?? t("state.empty")}
    </p>
  );
}

/** A heading and a one-line explanation, at the top of every screen. */
export function ScreenHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="bo-header">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold" dir="auto">
          {title}
        </h1>
        {subtitle === undefined ? null : (
          <p className="text-body text-secondary" dir="auto">
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </header>
  );
}

/**
 * A module whose API does not exist yet.
 *
 * Deliberately not a mock. The owner's brief forbids placeholder cards and invented production
 * data, and a screen that shows plausible fake figures is worse than one that says what is
 * missing: somebody will read the fake ones as real.
 */
export function NotBuilt({ title, body }: { title: string; body: string }) {
  return (
    <div className="bo-tile" role="note">
      <p className="text-body font-medium" dir="auto">
        {title}
      </p>
      <p className="text-body text-secondary" dir="auto">
        {body}
      </p>
    </div>
  );
}
