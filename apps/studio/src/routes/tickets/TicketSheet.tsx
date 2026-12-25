import { Link } from "@tanstack/react-router";
import type { TicketDetail, TicketPriority } from "@wakeel/contracts/browser";
import { Button, buttonClasses, Field, Select, Sheet, Skeleton, Textarea } from "@wakeel/ui";
import { useMemo, useState } from "react";
import { useMe } from "../../api/inbox";
import { useWorkspace } from "../../api/queries";
import { type TicketChange, useTicket, useTicketChange } from "../../api/tickets";
import { useLocale } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useTicketsT } from "./copy";
import { eventLine, TICKET_PRIORITIES } from "./model";
import { StatusBadge } from "./TicketsTable";

/**
 * One ticket (ADR-139): whose problem, what the agent understood, and the next thing to do. The
 * answer to the customer is written in the conversation, one press away, not here.
 */
export function TicketSheet({
  workspaceId,
  ticketId,
  canWrite,
  onClose,
}: {
  workspaceId: string;
  ticketId: string | undefined;
  canWrite: boolean;
  onClose: () => void;
}) {
  const t = useTicketsT();
  const ticket = useTicket(workspaceId, ticketId);
  return (
    <Sheet
      open={ticketId !== undefined}
      onOpenChange={(o) => !o && onClose()}
      title={ticket.data ? t("tickets.numbered", { number: ticket.data.number }) : t("tickets.col.ticket")}
    >
      {ticket.isError ? (
        <div className="wk-sheet">
          <ProblemBanner error={ticket.error} />
        </div>
      ) : ticket.data ? (
        <TicketBody key={ticket.data.id} workspaceId={workspaceId} ticket={ticket.data} canWrite={canWrite} />
      ) : (
        <div className="wk-sheet" aria-hidden="true">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      )}
    </Sheet>
  );
}

function TicketBody({
  workspaceId,
  ticket,
  canWrite,
}: {
  workspaceId: string;
  ticket: TicketDetail;
  canWrite: boolean;
}) {
  const t = useTicketsT();
  const { locale } = useLocale();
  const me = useMe(workspaceId);
  const mayAssign = useWorkspace(workspaceId).data?.permissions.includes("inbox.assign") ?? false;
  const change = useTicketChange(workspaceId, ticket);
  const [solving, setSolving] = useState(false);
  const [solution, setSolution] = useState("");
  const when = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);
  const nameOf = (id: string) => {
    const m = me.members.find((x) => x.id === id);
    return m ? (m.name ?? m.email) : undefined;
  };
  const run = (c: TicketChange, done?: () => void) => change.mutate(c, { onSuccess: done });
  const solved = ticket.status === "solved";
  const free = ticket.assigneeMembershipId === null;
  const editable = canWrite && !solved;

  return (
    <div className="wk-sheet">
      <div className="wk-sheet__who">
        <div className="wk-sheet__who-text">
          <span className="text-body text-secondary">
            <bdi dir="auto">{ticket.customerName ?? t(`tickets.openedBy.${ticket.origin}`)}</bdi>
          </span>
          <bdi dir="auto" className="text-heading text-primary">
            {ticket.subject}
          </bdi>
        </div>
        <StatusBadge status={ticket.status} />
      </div>

      <div className="flex flex-wrap gap-5">
        {editable && free ? (
          <Button
            variant="primary"
            disabled={change.isPending || !me.membershipId}
            onClick={() => run({ do: "assign", body: { membershipId: me.membershipId ?? null } })}
          >
            {t("tickets.take")}
          </Button>
        ) : null}
        {ticket.threadId ? (
          <Link
            to="/w/$workspaceId/inbox"
            params={{ workspaceId }}
            search={{ thread: ticket.threadId }}
            className={buttonClasses()}
          >
            {t("tickets.openConversation")}
          </Link>
        ) : null}
        {editable ? (
          <>
            <Button
              variant={free ? "secondary" : "primary"}
              aria-expanded={solving}
              onClick={() => setSolving(!solving)}
            >
              {t("tickets.solve")}
            </Button>
            <Button
              disabled={change.isPending}
              onClick={() => run({ do: "update", body: { status: ticket.status === "waiting" ? "open" : "waiting" } })}
            >
              {t(ticket.status === "waiting" ? "tickets.resume" : "tickets.wait")}
            </Button>
          </>
        ) : null}
        {canWrite && solved ? (
          <Button disabled={change.isPending} onClick={() => run({ do: "reopen", body: {} })}>
            {t("tickets.reopen")}
          </Button>
        ) : null}
      </div>
      {change.isError ? <ProblemBanner error={change.error} /> : null}

      {solving && editable ? (
        <div className="wk-block">
          <Field
            label={t("tickets.solution")}
            help={t(ticket.threadId ? "tickets.solution.help" : "tickets.solution.helpAlone")}
          >
            {(p) => (
              <Textarea
                {...p}
                dir="auto"
                maxLength={1000}
                value={solution}
                onChange={(e) => setSolution(e.target.value)}
              />
            )}
          </Field>
          <div>
            <Button
              variant="primary"
              disabled={change.isPending}
              onClick={() =>
                run({ do: "solve", body: solution.trim() ? { solution } : {} }, () => {
                  setSolving(false);
                  setSolution("");
                })
              }
            >
              {t("tickets.confirmSolve")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="wk-form-grid">
        <Field label={t("tickets.col.assignee")}>
          {(p) => (
            <Select
              {...p}
              value={ticket.assigneeMembershipId ?? ""}
              disabled={!editable || !mayAssign || change.isPending}
              onChange={(e) => run({ do: "assign", body: { membershipId: e.target.value || null } })}
            >
              <option value="">{t("tickets.nobody")}</option>
              {me.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name ?? m.email}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("tickets.col.priority")}>
          {(p) => (
            <Select
              {...p}
              value={ticket.priority}
              disabled={!editable || change.isPending}
              onChange={(e) => run({ do: "update", body: { priority: e.target.value as TicketPriority } })}
            >
              {TICKET_PRIORITIES.map((x) => (
                <option key={x} value={x}>
                  {t(`tickets.priority.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      {ticket.solution ? (
        <div className="wk-block">
          <h3 className="wk-block__title">{t("tickets.section.solution")}</h3>
          <p dir="auto" className="m-0 whitespace-pre-wrap break-words text-body text-secondary">
            {ticket.solution}
          </p>
        </div>
      ) : null}
      {ticket.summary ? (
        <div className="wk-block">
          <h3 className="wk-block__title">{t("tickets.section.summary")}</h3>
          <p dir="auto" className="m-0 whitespace-pre-wrap break-words text-body text-secondary">
            {ticket.summary}
          </p>
        </div>
      ) : null}

      <div className="wk-block">
        <h3 className="wk-block__title">{t("tickets.section.history")}</h3>
        <ol className="wk-history">
          {ticket.events.map((e) => (
            <li key={e.id}>
              <bdi className="text-body text-primary">{eventLine(e, t, nameOf)}</bdi>
              <span className="text-small text-tertiary">{when.format(new Date(e.at))}</span>
              {e.kind === "handed_over" && e.detail ? (
                <bdi dir="auto" className="text-small text-secondary">
                  {e.detail}
                </bdi>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
