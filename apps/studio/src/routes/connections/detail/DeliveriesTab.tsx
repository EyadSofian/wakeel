// The Deliveries tab: every webhook delivery, filtered to the dead ones on request, with send again.
import type { BridgeDelivery } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Skeleton, Table, Td, THead, Th, Tr, tabClasses } from "@wakeel/ui";
import { useState } from "react";
import { useDeliveries, useReplay } from "../../../api/connections";
import { useLocale, useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { canReplay, deliveryStatus, describeError } from "../model";
import { type Ids, Section } from "./shared";

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export function DeliveriesTab(ids: Ids) {
  const t = useT();
  const [filter, setFilter] = useState<"all" | "dead">("all");
  const deliveries = useDeliveries(ids.workspaceId, ids.botId, ids.connectionId, filter);
  const replay = useReplay(ids.workspaceId, ids.botId, ids.connectionId);
  return (
    <Section
      title={t("connections.deliveries.title")}
      description={t("connections.deliveries.description")}
      actions={
        <div role="tablist" aria-label={t("connections.deliveries.filter")} className="flex gap-6">
          {(["all", "dead"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={f === filter}
              className={tabClasses(f === filter)}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? t("connections.deliveries.filter.all") : t("connections.deliveries.filter.dead")}
            </button>
          ))}
        </div>
      }
    >
      {replay.isError ? <ProblemBanner error={replay.error} /> : null}
      {deliveries.isError ? (
        <ProblemBanner error={deliveries.error} />
      ) : deliveries.data && deliveries.data.length === 0 ? (
        <EmptyState
          title={
            filter === "dead"
              ? t("connections.deliveries.empty.dead.title")
              : t("connections.deliveries.empty.all.title")
          }
          detail={
            filter === "dead"
              ? t("connections.deliveries.empty.dead.detail")
              : t("connections.deliveries.empty.all.detail")
          }
        />
      ) : (
        <Table label={t("connections.deliveries.title")}>
          <THead>
            <tr>
              <Th>{t("connections.deliveries.col.event")}</Th>
              <Th>{t("connections.deliveries.col.conversation")}</Th>
              <Th>{t("connections.col.status")}</Th>
              <Th>{t("connections.deliveries.col.attempts")}</Th>
              <Th>{t("connections.deliveries.col.response")}</Th>
              <Th>{t("connections.deliveries.col.problem")}</Th>
              <Th>
                <span className="sr-only">{t("connections.col.actions")}</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {deliveries.isPending
              ? [0, 1, 2].map((i) => (
                  <Tr key={i} aria-hidden="true">
                    {[0, 1, 2, 3, 4, 5, 6].map((col) => (
                      <Td key={col}>
                        <Skeleton className="h-3 w-11" />
                      </Td>
                    ))}
                  </Tr>
                ))
              : (deliveries.data ?? []).map((d) => (
                  <DeliveryRow
                    key={d.eventId}
                    delivery={d}
                    onReplay={() => replay.mutate(d.eventId)}
                    pending={replay.isPending}
                  />
                ))}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

function DeliveryRow({
  delivery: d,
  onReplay,
  pending,
}: {
  delivery: BridgeDelivery;
  onReplay: () => void;
  pending: boolean;
}) {
  const { t, formatDate, locale } = useLocale();
  const status = deliveryStatus(d);
  const problem = describeError(d.error, t, locale);
  return (
    <Tr>
      <Td>
        <code dir="ltr" className="font-mono text-code-small text-primary">
          {d.eventType}
        </code>
        {d.seq !== undefined ? <span className="ms-3 text-small text-tertiary">#{d.seq}</span> : null}
      </Td>
      <Td>
        <code dir="ltr" className="font-mono text-code-small text-secondary">
          {d.conversationId ? `${d.conversationId.slice(0, 10)}…` : t("connections.deliveries.test")}
        </code>
      </Td>
      <Td>
        <Badge tone={status.tone}>{t(status.label)}</Badge>
      </Td>
      <Td className="text-secondary">
        {d.attempt}
        {d.status === "pending" && d.nextAttemptAt ? (
          <span className="block text-small text-tertiary">
            {t("connections.deliveries.next", { when: formatDate(new Date(d.nextAttemptAt), DATE_TIME) })}
          </span>
        ) : null}
      </Td>
      <Td className="text-secondary">{d.responseStatus ?? "—"}</Td>
      <Td className="max-w-node text-secondary">
        {problem ? (
          <span className="block truncate" title={problem.fix || problem.title}>
            {problem.title}
          </span>
        ) : (
          "—"
        )}
      </Td>
      <Td className="text-end">
        {canReplay(d) ? (
          <Button variant="ghost" size="compact" disabled={pending} onClick={onReplay}>
            {t("connections.deliveries.sendAgain")}
          </Button>
        ) : null}
      </Td>
    </Tr>
  );
}
