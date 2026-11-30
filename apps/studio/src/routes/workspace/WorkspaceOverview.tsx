import { Skeleton, WakeelkIcon } from "@wakeel/ui";

/** Counts describe the fetched bot list; absent data remains unknown rather than becoming zero. */
export function WorkspaceOverview({
  name,
  counts,
  loading,
}: {
  name: string | undefined;
  counts: { total: number; live: number; draft: number } | undefined;
  loading: boolean;
}) {
  return (
    <section className="wk-workspace-overview" aria-label="Workspace overview" aria-busy={loading}>
      <div className="wk-workspace-intro">
        <p className="wk-workspace-eyebrow">
          <WakeelkIcon name="workflows" className="size-icon" />
          Workspace overview
        </p>
        {loading ? (
          <Skeleton className="h-9 w-node" />
        ) : (
          <h2 dir="auto" className="wk-workspace-name wk-content-reveal">
            {name ?? "Your workspace"}
          </h2>
        )}
        <p className="max-w-inspector text-content text-secondary">
          Build conversations, test every turn, and keep your agents in view.
        </p>
      </div>
      <div className="wk-workspace-summary">
        <div className="wk-workspace-total">
          <span key={counts ? "ready" : "pending"} className="wk-workspace-count wk-content-reveal">
            {counts?.total ?? "—"}
          </span>
          <span className="text-body text-secondary">{counts?.total === 1 ? "bot shown" : "bots shown"}</span>
        </div>
        <div className="wk-workspace-states">
          <div className="wk-workspace-state">
            <span className="wk-state-mark" aria-hidden="true" />
            Published<strong>{counts?.live ?? "—"}</strong>
          </div>
          <div className="wk-workspace-state">
            <span className="wk-state-mark wk-state-mark-draft" aria-hidden="true" />
            In draft<strong>{counts?.draft ?? "—"}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}
