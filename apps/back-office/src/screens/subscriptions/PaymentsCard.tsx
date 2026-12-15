import type { BillingOrder } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Card, EmptyState, Skeleton, Table, Td, THead, Th, type Tone, Tr } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { Download, Receipt } from "lucide-react";
import { isBillingOff, useBillingOrders, useOrderInvoice } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { formatMoney, type OrderStatus, orderStatus } from "../../lib/money";

/**
 * A workspace's payments through Polar, each with Polar's invoice (ADR-106 amendment 11). Polar is
 * the seller, and its terms (§10.1) bar Wakeelk from issuing an invoice of its own.
 *
 * Read with `subscriptions.read`. The list itself is the proof a workspace pays: an administrator's
 * subscription has none. When payments are off on the platform the api answers
 * `billing_not_configured`, which is a fact about the platform rather than a fault, so it is a quiet
 * note and not an error card.
 *
 * The invoice's address is Polar's and short-lived, so it is asked for on the click and opened in a
 * new tab; a failure is said on its own row, under the button that was pressed.
 */

const ORDER_STATUS: Record<OrderStatus, { label: MessageKey; tone?: Tone }> = {
  paid: { label: "payments.status.paid", tone: "success" },
  refunded: { label: "payments.status.refunded" },
  partiallyRefunded: { label: "payments.status.partiallyRefunded", tone: "warning" },
  pending: { label: "payments.status.pending", tone: "warning" },
};

export function PaymentsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const orders = useBillingOrders(workspaceId);
  const invoice = useOrderInvoice(workspaceId);
  const failedId = invoice.isError ? (invoice.variables ?? null) : null;
  const busyId = invoice.isPending ? (invoice.variables ?? null) : null;
  const off = orders.isError && isBillingOff(orders.error);
  // A table runs to the card's edges; a message keeps the card's padding.
  const table = !orders.isError && (orders.isPending || orders.data.length > 0);

  return (
    <Card title={t("payments.title")} icon={<Receipt />} flush={table} busy={orders.isPending}>
      {off ? (
        <Banner tone="info" title={t("payments.offTitle")}>
          {t("payments.offBody")}
        </Banner>
      ) : orders.isError ? (
        <PaymentsFailed error={orders.error} onRetry={() => void orders.refetch()} />
      ) : orders.isPending ? (
        <PaymentsSkeleton />
      ) : orders.data.length === 0 ? (
        <EmptyState title={t("payments.emptyTitle")} detail={t("payments.emptyBody")} />
      ) : (
        <Table label={t("payments.title")}>
          <PaymentsHead />
          <tbody>
            {orders.data.map((order) => (
              <OrderRow
                key={order.id}
                order={order}
                busy={busyId === order.id}
                // One invoice opens at a time, so a second click cannot race the first.
                disabled={busyId !== null}
                error={failedId === order.id ? invoice.error : null}
                onInvoice={() => invoice.mutate(order.id)}
              />
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

/**
 * A failure inside the card says so in a banner, not a second card nested in the first: the api's
 * own title and fix, the request id to quote, and Try again.
 */
function PaymentsFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useT();
  const problem = error instanceof ApiError && error.problem.status > 0 ? error.problem : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Banner tone="error" title={problem?.title ?? t("state.errorTitle")}>
        {problem?.fix ? <span dir="auto">{problem.fix}</span> : null}
        {problem?.requestId ? (
          <span className="block text-small text-tertiary">
            <bdi dir="ltr">{problem.requestId}</bdi>
          </span>
        ) : null}
      </Banner>
      <div>
        <Button type="button" size="compact" variant="secondary" onClick={onRetry}>
          {t("state.retry")}
        </Button>
      </div>
    </div>
  );
}

/** Why Polar's invoice did not open: the api's title, fix and request id. */
function InvoiceFailed({ error }: { error: unknown }) {
  const t = useT();
  const problem = error instanceof ApiError && error.problem.status > 0 ? error.problem : undefined;
  return (
    <Banner tone="error" title={problem?.title ?? t("state.errorTitle")}>
      {problem?.fix ? <span dir="auto">{problem.fix}</span> : null}
      {problem?.requestId ? (
        <span className="block text-small text-tertiary">
          <bdi dir="ltr">{problem.requestId}</bdi>
        </span>
      ) : null}
    </Banner>
  );
}

function PaymentsHead() {
  const t = useT();
  return (
    <THead>
      <Tr>
        <Th>{t("payments.date")}</Th>
        <Th className="w-full">{t("payments.description")}</Th>
        <Th>{t("payments.amount")}</Th>
        <Th>{t("payments.status")}</Th>
        <Th>{t("payments.invoiceNumber")}</Th>
        <Th>
          <span className="sr-only">{t("payments.invoice")}</span>
        </Th>
      </Tr>
    </THead>
  );
}

function OrderRow({
  order,
  busy,
  disabled,
  error,
  onInvoice,
}: {
  order: BillingOrder;
  busy: boolean;
  disabled: boolean;
  error: unknown;
  onInvoice: () => void;
}) {
  const t = useT();
  const { formatDate } = useLocale();
  const status = orderStatus(order);
  const date = formatDate(order.createdAt, { dateStyle: "medium" });
  const tone = ORDER_STATUS[status].tone;
  return (
    <>
      <Tr>
        <Td className="whitespace-nowrap tabular-nums text-secondary">{date}</Td>
        <Td className="max-w-0 truncate text-primary">
          <span dir="auto">{order.description}</span>
        </Td>
        <Td className="whitespace-nowrap">
          <span className="flex flex-col">
            {/* Dollars in every language, written as Polar's receipt writes them. */}
            <span dir="ltr" className="tabular-nums text-primary">
              {formatMoney(order.totalAmount, order.currency)}
            </span>
            {status === "partiallyRefunded" ? (
              <span className="text-small text-secondary">
                {t("payments.refunded", { amount: `⁦${formatMoney(order.refundedAmount, order.currency)}⁩` })}
              </span>
            ) : null}
          </span>
        </Td>
        <Td>
          <Badge {...(tone === undefined ? {} : { tone })}>{t(ORDER_STATUS[status].label)}</Badge>
        </Td>
        <Td className="whitespace-nowrap text-secondary">
          <span dir="ltr">{order.invoiceNumber ?? "—"}</span>
        </Td>
        <Td className="text-end">
          {order.paid ? (
            <Button
              type="button"
              size="compact"
              variant="ghost"
              icon={<Download />}
              disabled={disabled}
              aria-label={t("payments.downloadFor", { date })}
              onClick={onInvoice}
            >
              {busy ? t("payments.opening") : t("payments.download")}
            </Button>
          ) : null}
        </Td>
      </Tr>
      {error ? (
        <tr className="border-b border-hairline last:border-b-0">
          <td colSpan={6} className="px-7 pb-5">
            <InvoiceFailed error={error} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** The table's shape while the api answers: a header and three rows. */
function PaymentsSkeleton() {
  const t = useT();
  return (
    <>
      <span role="status" className="sr-only">
        {t("payments.loading")}
      </span>
      <Table label={t("payments.title")}>
        <PaymentsHead />
        <tbody aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Tr key={i}>
              {[0, 1, 2, 3, 4, 5].map((c) => (
                <Td key={c}>
                  <Skeleton className="h-4 w-full" />
                </Td>
              ))}
            </Tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
