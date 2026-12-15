import type { WorkspaceSummary } from "@wakeel/contracts/browser";

/**
 * Which workspace's Billing page "Subscription and invoices" opens: the one on screen, else the
 * person's first; `undefined` (the entry is left out) when they have none, or the list has not
 * answered yet.
 */
export function billingWorkspaceFor(
  current: string | undefined,
  workspaces: readonly Pick<WorkspaceSummary, "id">[] | undefined,
): string | undefined {
  return current ?? workspaces?.[0]?.id;
}
