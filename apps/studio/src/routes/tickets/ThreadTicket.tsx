import { Link } from "@tanstack/react-router";
import type { ThreadDetail } from "@wakeel/contracts/browser";
import { Button } from "@wakeel/ui";
import { Ticket } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "../../api/queries";
import { CreateTicketDialog } from "./CreateTicketDialog";
import { useTicketsT } from "./copy";
import { StatusBadge } from "./TicketsTable";

/** The conversation's ticket in the inbox's side panel: the open one, or a way to open one. */
export function ThreadTicket({
  workspaceId,
  threadId,
  ticket,
}: {
  workspaceId: string;
  threadId: string;
  ticket: ThreadDetail["ticket"];
}) {
  const t = useTicketsT();
  const permissions = useWorkspace(workspaceId).data?.permissions ?? [];
  const [creating, setCreating] = useState(false);
  if (!permissions.includes("ticket.read")) return null;
  return (
    <section className="wk-contact__section" aria-labelledby="ctx-ticket">
      <h4 id="ctx-ticket" className="wk-contact__heading">
        {t("tickets.inbox.heading")}
      </h4>
      {ticket ? (
        <span className="wk-props__value">
          <Link
            to="/w/$workspaceId/tickets"
            params={{ workspaceId }}
            search={{ ticket: ticket.id }}
            className="text-small text-accent-text"
          >
            {t("tickets.numbered", { number: ticket.number })}
          </Link>
          <StatusBadge status={ticket.status} />
        </span>
      ) : (
        <>
          <p className="wk-props__empty">{t("tickets.inbox.none")}</p>
          {permissions.includes("ticket.write") ? (
            <div className="wk-contact__actions">
              <Button
                size="compact"
                icon={<Ticket className="size-icon" aria-hidden="true" />}
                onClick={() => setCreating(true)}
              >
                {t("tickets.new")}
              </Button>
            </div>
          ) : null}
        </>
      )}
      <CreateTicketDialog
        workspaceId={workspaceId}
        open={creating}
        threadId={threadId}
        onClose={() => setCreating(false)}
      />
    </section>
  );
}
