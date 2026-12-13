import { EmptyState, Skeleton } from "../components/Feedback";
import { Card } from "./Widgets";

/**
 * The in-page states every dashboard screen has (design system: no screen ships without them;
 * ADR-092, ADR-102 §3), as cards. They take their words as props, so each app passes its own
 * catalogue's text and nothing here invents a sentence.
 */

/** Loading: `aria-busy` with polite text, so a screen reader is told once rather than per row. */
export function LoadingCard({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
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
 * A failure, in the api's own words when it gave some: its title and fix are written to be read
 * (CLAUDE.md §6), and a second local wording would be one more place to keep true.
 */
export function ProblemCard({
  title,
  fix,
  requestId,
  retry,
}: {
  title: string;
  fix?: string;
  requestId?: string;
  retry?: { label: string; onRetry: () => void };
}) {
  return (
    <div role="alert">
      <Card>
        <p className="text-title font-semibold" dir="auto">
          {title}
        </p>
        {fix === undefined || fix === "" ? null : (
          <p className="text-body text-secondary" dir="auto">
            {fix}
          </p>
        )}
        {requestId === undefined || requestId === "" ? null : (
          <p className="text-micro text-tertiary tabular-nums">{requestId}</p>
        )}
        {retry === undefined ? null : (
          <div>
            <button type="button" className="wk-tool-button" onClick={retry.onRetry}>
              {retry.label}
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Nothing to show yet, said in one sentence and, when it helps, how to change that. */
export function EmptyCard({ title, detail }: { title: string; detail?: string }) {
  return (
    <Card>
      <EmptyState title={title} {...(detail === undefined ? {} : { detail })} />
    </Card>
  );
}
