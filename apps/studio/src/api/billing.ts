import { useMutation, useQuery } from "@tanstack/react-query";
import { type BillingCheckoutRequest, BillingRedirect, WorkspaceBilling } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/** Settings → Billing (ADR-106): what the workspace pays for, and the way to Polar. */
export const billingKeys = { billing: (ws: string) => ["workspace", ws, "billing"] as const };

/**
 * The workspace's paid state. `refetchInterval` is the screen's: it polls only while a buyer back
 * from Polar waits for the webhook to land.
 */
export function useBilling(ws: string, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: billingKeys.billing(ws),
    queryFn: async () => WorkspaceBilling.parse(await api("GET", `/v1/workspaces/${ws}/billing`)),
    refetchInterval,
  });
}

/**
 * Leaves for Polar: its hosted checkout or customer portal, never in a frame. The page is gone once
 * the address changes, so nothing is refreshed here.
 */
function leaveFor(url: string): void {
  window.location.assign(url);
}

export function useBillingCheckout(ws: string) {
  return useMutation({
    mutationFn: async (body: BillingCheckoutRequest) =>
      BillingRedirect.parse(await api("POST", `/v1/workspaces/${ws}/billing/checkout`, body)),
    onSuccess: ({ url }) => leaveFor(url),
  });
}

export function useBillingPortal(ws: string) {
  return useMutation({
    mutationFn: async () => BillingRedirect.parse(await api("POST", `/v1/workspaces/${ws}/billing/portal`)),
    onSuccess: ({ url }) => leaveFor(url),
  });
}
