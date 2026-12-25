import type { Ticket } from "@wakeel/contracts/browser";
import { Badge } from "@wakeel/ui";
import { useMemo } from "react";
import { useMe } from "../../api/inbox";
import { useLocale } from "../../i18n";
import { ChannelMark } from "../inbox/ChannelMark";
import { useTicketsT } from "./copy";
import { shortDate } from "./model";

const COLUMNS = ["ticket", "customer", "status", "priority", "assignee", "opened"] as const;

export function StatusBadge({ status }: { status: Ticket["status"] }) {
  const t = useTicketsT();
  return (
    <Badge tone={status === "solved" ? "success" : status === "waiting" ? "warning" : undefined}>
      {t(`tickets.status.${status}`)}
    </Badge>
  );
}

/** Tickets as rows, newest first: number and subject, whose problem it is, and who has it. */
export function TicketsTable({
  workspaceId,
  rows,
  onOpen,
}: {
  workspaceId: string;
  rows: Ticket[];
  onOpen: (ticketId: string) => void;
}) {
  const t = useTicketsT();
  const { locale } = useLocale();
  const me = useMe(workspaceId);
  const when = useMemo(() => shortDate(locale, new Date()), [locale]);
  return (
    <table className="wk-grid" aria-label={t("tickets.title")}>
      <thead>
        <tr>
          {COLUMNS.map((c) => (
            <th key={c} scope="col">
              {t(`tickets.col.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((x) => {
          const owner = me.members.find((m) => m.id === x.assigneeMembershipId);
          return (
            <tr
              key={x.id}
              tabIndex={0}
              onClick={() => onOpen(x.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(x.id);
                }
              }}
            >
              <td className="wk-grid__fill">
                <span className="flex gap-4">
                  <bdi dir="ltr" className="wk-grid__muted">
                    #{x.number}
                  </bdi>
                  <bdi dir="auto" className="wk-grid__title min-w-0 truncate">
                    {x.subject}
                  </bdi>
                </span>
              </td>
              <td>
                <span className="inline-flex items-center gap-3">
                  {x.channelKind ? <ChannelMark kind={x.channelKind} size="sm" /> : null}
                  <bdi dir="auto" className="wk-grid__muted">
                    {x.customerName ?? "—"}
                  </bdi>
                </span>
              </td>
              <td>
                <StatusBadge status={x.status} />
              </td>
              <td>
                {x.priority === "urgent" || x.priority === "high" ? (
                  <Badge tone={x.priority === "urgent" ? "error" : "warning"}>
                    {t(`tickets.priority.${x.priority}`)}
                  </Badge>
                ) : (
                  <span className="wk-grid__muted">{t(`tickets.priority.${x.priority}`)}</span>
                )}
              </td>
              <td>
                <bdi dir="auto" className="wk-grid__muted">
                  {x.assigneeMembershipId ? (owner?.name ?? owner?.email ?? "—") : t("tickets.nobody")}
                </bdi>
              </td>
              <td className="wk-grid__late">
                <span className="wk-grid__muted">{when(new Date(x.createdAt))}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
