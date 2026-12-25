import type { TicketView } from "@wakeel/contracts/browser";
import {
  Button,
  Card,
  EmptyState,
  FloatingSwitcher,
  SEGMENT_ITEM,
  SegmentedActions,
  Skeleton,
  StatCard,
  WidgetGrid,
} from "@wakeel/ui";
import { Hourglass, Plus, Ticket, UserRound, UserRoundX } from "lucide-react";
import { useState } from "react";
import { useInboxEvents } from "../../api/inbox";
import { useWorkspace } from "../../api/queries";
import { useTicketCounts, useTickets } from "../../api/tickets";
import { useLocale } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateTicketDialog } from "./CreateTicketDialog";
import { useTicketsT } from "./copy";
import { TicketSheet } from "./TicketSheet";
import { TicketsTable } from "./TicketsTable";

const VIEWS = ["unsolved", "unassigned", "mine", "waiting", "solved"] as const satisfies readonly TicketView[];

/** Tickets (ADR-139): the problems a person has to look into, and who is on each. */
export function TicketsScreen({
  workspaceId,
  ticketId,
  onOpen,
}: {
  workspaceId: string;
  ticketId: string | undefined;
  onOpen: (ticketId: string | undefined) => void;
}) {
  const t = useTicketsT();
  const { locale } = useLocale();
  useInboxEvents(workspaceId);
  const canWrite = useWorkspace(workspaceId).data?.permissions.includes("ticket.write") ?? false;
  const [view, setView] = useState<TicketView>("unsolved");
  const [creating, setCreating] = useState(false);
  const counts = useTicketCounts(workspaceId);
  const tickets = useTickets(workspaceId, view);
  const rows = tickets.data?.pages.flatMap((p) => p.data) ?? [];
  const c = counts.data;
  const stats = [
    { icon: <Ticket />, tone: "ink", value: c?.unsolved, caption: t("tickets.view.unsolved") },
    { icon: <UserRoundX />, tone: "highlight", value: c?.unassigned, caption: t("tickets.view.unassigned") },
    { icon: <UserRound />, tone: "accent", value: c?.mine, caption: t("tickets.view.mine") },
    { icon: <Hourglass />, tone: "info", value: c?.waiting, caption: t("tickets.stat.waiting") },
  ] as const;
  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("tickets.title")}
          description={t("tickets.description")}
          actions={
            canWrite ? (
              <SegmentedActions label={t("tickets.actions")}>
                <button type="button" className={SEGMENT_ITEM} data-primary="" onClick={() => setCreating(true)}>
                  <Plus />
                  {t("tickets.new")}
                </button>
              </SegmentedActions>
            ) : null
          }
        />
        {counts.isError ? null : (
          <WidgetGrid>
            {stats.map((s) => (
              <StatCard key={s.caption} {...s} value={s.value ?? 0} loading={!c} locale={locale} />
            ))}
          </WidgetGrid>
        )}
        {tickets.isError ? (
          <ProblemBanner error={tickets.error} />
        ) : tickets.isPending ? (
          <Card label={t("tickets.title")} busy>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </Card>
        ) : rows.length === 0 ? (
          <Card label={t("tickets.title")}>
            <EmptyState title={t(`tickets.empty.${view}`)} detail={t("tickets.empty.detail")} />
          </Card>
        ) : (
          <Card flush label={t("tickets.title")}>
            <div className="isolate -mt-5 overflow-x-auto rounded-xl">
              <TicketsTable workspaceId={workspaceId} rows={rows} onOpen={onOpen} />
            </div>
          </Card>
        )}
        {tickets.hasNextPage ? (
          <div>
            <Button onClick={() => void tickets.fetchNextPage()} disabled={tickets.isFetchingNextPage}>
              {t("tickets.loadMore")}
            </Button>
          </div>
        ) : null}
        <FloatingSwitcher
          label={t("tickets.views")}
          title={t("tickets.show")}
          value={view}
          onChange={setView}
          options={VIEWS.map((value) => ({ value, label: t(`tickets.view.${value}`) }))}
        />
      </Page>
      <CreateTicketDialog
        workspaceId={workspaceId}
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={onOpen}
      />
      <TicketSheet
        workspaceId={workspaceId}
        ticketId={ticketId}
        canWrite={canWrite}
        onClose={() => onOpen(undefined)}
      />
    </AppShell>
  );
}
