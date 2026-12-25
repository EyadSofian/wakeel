import type { TicketEvent, TicketPriority } from "@wakeel/contracts/browser";
import type { TicketsKey } from "../../i18n/messages/tickets";
import type { PageT } from "../../i18n/page-copy";

/** Written here, not read from the contract, so the page does not load its schemas (ADR-102). */
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const satisfies readonly TicketPriority[];

/** One line of a ticket's history in words. `nameOf` gives a member's name, or nothing once they left. */
export function eventLine(
  e: TicketEvent,
  t: PageT<TicketsKey>,
  nameOf: (membershipId: string) => string | undefined,
): string {
  const who = (id: string | null) => (id ? nameOf(id) : undefined) ?? t("tickets.someone");
  const name = who(e.actorMembershipId);
  switch (e.kind) {
    case "opened":
      return e.actorMembershipId ? t("tickets.event.opened", { name }) : t("tickets.event.openedAgent");
    case "assigned":
      if (e.toMembershipId === null) return t("tickets.event.released", { name });
      return e.toMembershipId === e.actorMembershipId || e.actorMembershipId === null
        ? t("tickets.event.taken", { name: who(e.toMembershipId) })
        : t("tickets.event.assigned", { name, to: who(e.toMembershipId) });
    case "open":
      return e.actorMembershipId ? t("tickets.event.open", { name }) : t("tickets.event.openCustomer");
    case "solved":
      return e.actorMembershipId ? t("tickets.event.solved", { name }) : t("tickets.event.solvedAuto");
    case "priority":
      return t("tickets.event.priority", { name, priority: t(priorityKey(e.detail)) });
    case "handed_over":
      return t("tickets.event.handed_over");
    case "waiting":
      return t("tickets.event.waiting", { name });
    case "reopened":
      return t("tickets.event.reopened", { name });
  }
}

const priorityKey = (value: string | null): TicketsKey =>
  value === "low" || value === "high" || value === "urgent" ? `tickets.priority.${value}` : "tickets.priority.normal";

/** A row's date in the space a column has: the time while it is this year's, the year once it is not. */
export function shortDate(locale: string, now: Date): (date: Date) => string {
  const day = { month: "short", day: "numeric" } as const;
  const recent = new Intl.DateTimeFormat(locale, { ...day, hour: "numeric", minute: "2-digit" });
  const older = new Intl.DateTimeFormat(locale, { ...day, year: "numeric" });
  return (date) => (date.getFullYear() === now.getFullYear() ? recent : older).format(date);
}
