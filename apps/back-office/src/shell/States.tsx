import { DashboardHeader, EmptyCard, LoadingCard, ProblemCard } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import type { ReactNode } from "react";
import { useT } from "../i18n";

/**
 * The four states every screen has (design system: no screen ships without them), bound to the
 * Back Office's words. The cards themselves are shared with the Studio (`@wakeel/ui`, ADR-102 §3).
 */

export function Loading() {
  const t = useT();
  return <LoadingCard label={t("state.loading")} />;
}

/**
 * An error, as the api described it: its own title and fix, rather than a local paraphrase. A
 * failure that never reached the api, or brought no problem document, gets the catalogue's title.
 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const problem = error instanceof ApiError && error.problem.status > 0 ? error.problem : undefined;
  return (
    <ProblemCard
      title={problem?.title ?? t("state.errorTitle")}
      {...(problem === undefined ? {} : { fix: problem.fix, requestId: problem.requestId })}
      {...(onRetry === undefined ? {} : { retry: { label: t("state.retry"), onRetry } })}
    />
  );
}

export function Empty({ children }: { children?: string }) {
  const t = useT();
  return <EmptyCard title={children ?? t("state.empty")} />;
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
      <EmptyCard title={title} detail={body} />
    </div>
  );
}
