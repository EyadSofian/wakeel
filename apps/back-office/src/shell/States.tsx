import { Card, DashboardHeader, EmptyState, Skeleton } from "@wakeel/ui";
import type { ReactNode } from "react";
import { ApiError } from "../api/client";
import { useT } from "../i18n";

/**
 * The four states every screen has (design system: no screen ships without them), on the shared
 * dashboard cards (ADR-092).
 *
 * They live together because the alternative is each screen inventing its own, which is how a
 * product ends up with four spellings of "that did not load".
 */

export function Loading() {
  const t = useT();
  // `aria-busy` with polite live text, so a screen reader is told once rather than on every row.
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t("state.loading")}</span>
      <Card>
        <div className="flex flex-col gap-5" aria-hidden="true">
          <Skeleton className="h-6 w-11" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </Card>
    </div>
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
    <div role="alert">
      <Card>
        <p className="text-title font-semibold" dir="auto">
          {problem?.title ?? t("state.errorTitle")}
        </p>
        {problem?.fix === undefined ? null : (
          <p className="text-body text-secondary" dir="auto">
            {problem.fix}
          </p>
        )}
        {problem?.requestId === undefined ? null : (
          <p className="text-micro text-tertiary tabular-nums">{problem.requestId}</p>
        )}
        {onRetry === undefined ? null : (
          <div>
            <button type="button" className="wk-tool-button" onClick={onRetry}>
              {t("state.retry")}
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

export function Empty({ children }: { children?: string }) {
  const t = useT();
  return (
    <Card>
      <EmptyState title={children ?? t("state.empty")} />
    </Card>
  );
}

/** The page header: a title and a one-line explanation, with the screen's own actions. */
export function ScreenHeader({
  title,
  subtitle,
  action,
  crumbs,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  crumbs?: ReactNode[];
}) {
  return <DashboardHeader crumbs={crumbs} title={title} description={subtitle} actions={action} />;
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
    <div role="note">
      <Card>
        <EmptyState title={title} detail={body} />
      </Card>
    </div>
  );
}
