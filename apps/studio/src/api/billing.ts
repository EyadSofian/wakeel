import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type BillingCheckoutRequest,
  BillingClaim,
  BillingOrderList,
  BillingRedirect,
  WorkspaceBilling,
} from "@wakeel/contracts/browser";
import { api, isCode } from "@wakeel/web/api";
import { keys } from "./queries";

/** Settings → Billing (ADR-106): what the workspace pays for, and the way to Polar. */
export const billingKeys = {
  billing: (ws: string) => ["workspace", ws, "billing"] as const,
  orders: (ws: string) => ["workspace", ws, "billing", "orders"] as const,
  /** This browser's pay-first purchase, for the signed-in person (not a workspace's). */
  claim: ["billing", "claim"] as const,
};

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

// Payments ----------------------------------------------------------------------------------------

/**
 * The workspace's Polar orders, newest first as Polar lists them. Owners and admins only.
 * `refetchInterval` is the screen's: it polls only while a payment just made is not listed yet.
 */
export function useBillingOrders(ws: string, enabled: boolean, refetchInterval: number | false = false) {
  return useQuery({
    queryKey: billingKeys.orders(ws),
    queryFn: async () => BillingOrderList.parse(await api("GET", `/v1/workspaces/${ws}/billing/orders`)).orders,
    enabled,
    refetchInterval,
  });
}

/**
 * Opens the invoice for one order in a new tab: Polar's own, the only one there is. Polar is the
 * merchant of record and its terms (§10.1) bar Wakeelk from issuing its own (ADR-106 amendment 11).
 * The address is Polar's and short-lived, so it is fetched on the click and never kept; `noopener`
 * keeps Polar's page from reaching back into the Studio.
 */
export function useOrderInvoice(ws: string) {
  return useMutation({
    mutationFn: async (orderId: string) =>
      BillingRedirect.parse(
        await api("POST", `/v1/workspaces/${ws}/billing/orders/${encodeURIComponent(orderId)}/invoice`),
      ),
    onSuccess: ({ url }) => {
      window.open(url, "_blank", "noopener");
    },
  });
}

// Pay first, then sign up (ADR-106 amendment 9) -------------------------------------------------------

/**
 * Where this browser's pay-first purchase stands. The claim lives in an HttpOnly cookie the page
 * cannot read, so only the api can say. `refetchInterval` polls while Polar has not confirmed it.
 */
export function useBillingClaim(enabled: boolean, refetchInterval: number | false, retry = true) {
  return useQuery({
    queryKey: billingKeys.claim,
    queryFn: async () => BillingClaim.parse(await api("GET", "/v1/billing/claim")),
    enabled,
    refetchInterval,
    // `/` asks once and moves on: a failure there must not hold the landing on a blank screen.
    ...(retry ? {} : { retry: false }),
  });
}

/**
 * Gives this browser's purchase to a workspace the person owns. No body: the cookie carries the
 * claim, and `api()` adds the CSRF header. The answer is the workspace's billing, kept for the page
 * the person lands on next.
 */
export function useClaimPurchase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ws: string) => ({
      ws,
      billing: WorkspaceBilling.parse(await api("POST", `/v1/workspaces/${ws}/billing/claim`)),
    }),
    onSuccess: ({ ws, billing }) => {
      qc.setQueryData(billingKeys.billing(ws), billing);
      // The api cleared the cookie; the page now reads as claimed rather than asking again.
      qc.setQueryData<BillingClaim>(billingKeys.claim, (old) =>
        old === undefined || old.state === "none" ? old : { ...old, state: "claimed", workspaceId: ws },
      );
      void qc.invalidateQueries({ queryKey: keys.quota(ws) });
      void qc.invalidateQueries({ queryKey: keys.workspace(ws) });
    },
    onError: (error) => {
      // Polar has not confirmed it after all: the page goes back to waiting and asks again.
      if (isCode(error, "billing_claim_waiting")) void qc.invalidateQueries({ queryKey: billingKeys.claim });
    },
  });
}
