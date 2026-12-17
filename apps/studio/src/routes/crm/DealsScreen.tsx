import type { Currency, Deal, Pipeline } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FloatingSwitcher,
  HeaderSearch,
  SEGMENT_ITEM,
  SegmentedActions,
  Select,
  Skeleton,
  StatCard,
  Table,
  Td,
  THead,
  Th,
  Tr,
  useDebounced,
  WidgetGrid,
} from "@wakeel/ui";
import { CircleAlert, Clock, Handshake, Plus, Search, Trophy, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useDealSummary, useDeals, usePipelines } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateDealDialog } from "./CreateDealDialog";
import { DealSheet } from "./DealSheet";
import { formatMoney, formatMoneyShort } from "./model";

type View = "open" | "attention" | "won" | "lost";

/** The first total is the figure; any others (another currency) ride in the trend line, never summed. */
function money(totals: { currency: string; amountMinor: number }[] | undefined, locale: string, short = false) {
  const [first, ...rest] = totals ?? [];
  const show = short ? formatMoneyShort : formatMoney;
  return {
    value: first ? show(first.amountMinor, first.currency as Currency, locale) : "—",
    others: rest.map((m) => show(m.amountMinor, m.currency as Currency, locale)).join(" · "),
  };
}

/**
 * Deals (ADR-115 §2): the figures come from the database over every deal, not over the page on
 * screen. Open deals are a board with one column per stage; Won, Lost and "No next step" are lists.
 */
export function DealsScreen({
  workspaceId,
  dealId,
  onOpen,
}: {
  workspaceId: string;
  dealId: string | undefined;
  onOpen: (dealId: string | undefined) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const pipelines = usePipelines(workspaceId);
  const [picked, setPicked] = useState<string | undefined>();
  const [view, setView] = useState<View>("open");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed).trim();
  const [creating, setCreating] = useState(false);
  const pipeline: Pipeline | undefined =
    pipelines.data?.find((p) => p.id === picked) ?? pipelines.data?.find((p) => p.isDefault) ?? pipelines.data?.[0];
  const deals = useDeals(workspaceId, {
    ...(pipeline ? { pipelineId: pipeline.id } : {}),
    status: view === "attention" ? "open" : view,
    ...(view === "attention" ? { needsAttention: true } : {}),
    ...(search ? { search } : {}),
  });
  const summary = useDealSummary(workspaceId, pipeline?.id);
  const rows = useMemo(() => deals.data?.pages.flatMap((p) => p.data) ?? [], [deals.data]);
  const columns = (pipeline?.stages ?? []).filter((s) => s.kind === "open" && !s.archived);
  const s = summary.data;
  const open = money(s?.openTotals, locale, true);
  const won = money(s?.wonLast30Days, locale, true);

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("crm.deals.title")}
          description={t("crm.deals.description")}
          actions={
            <>
              <HeaderSearch label={t("crm.deals.search")} value={typed} onChange={setTyped} icon={<Search />} />
              {(pipelines.data?.length ?? 0) > 1 ? (
                <Select
                  aria-label={t("crm.deals.pipeline")}
                  value={pipeline?.id ?? ""}
                  onChange={(e) => setPicked(e.target.value)}
                >
                  {pipelines.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              ) : null}
              <SegmentedActions label={t("crm.deals.actions")}>
                <button type="button" className={SEGMENT_ITEM} data-primary="" onClick={() => setCreating(true)}>
                  <Plus />
                  {t("crm.deals.new")}
                </button>
              </SegmentedActions>
            </>
          }
        />
        {pipelines.isError ? <ProblemBanner error={pipelines.error} /> : null}

        <WidgetGrid>
          <StatCard
            icon={<Handshake />}
            tone="ink"
            loading={!s}
            locale={locale}
            value={s?.open ?? 0}
            caption={t("crm.stats.open")}
          />
          <StatCard
            icon={<CircleAlert />}
            tone="neutral"
            loading={!s}
            locale={locale}
            value={s?.needsAttention ?? 0}
            caption={t("crm.stats.attention")}
          />
          <StatCard
            icon={<Wallet />}
            tone="highlight"
            loading={!s}
            locale={locale}
            value={open.value}
            caption={t("crm.stats.value")}
            {...(open.others ? { trend: { label: open.others, good: null } } : {})}
          />
          <StatCard
            icon={<Trophy />}
            tone="accent"
            loading={!s}
            locale={locale}
            value={won.value}
            caption={t("crm.stats.won30")}
            {...(won.others ? { trend: { label: won.others, good: null } } : {})}
          />
        </WidgetGrid>

        {deals.isError ? (
          <ProblemBanner error={deals.error} />
        ) : deals.isPending || !pipeline ? (
          <div className="wk-board" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="wk-column">
                <Skeleton className="h-5 w-11" />
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
          </div>
        ) : view === "open" && s?.open === 0 && !search ? (
          <Card label={t("crm.deals.title")}>
            <EmptyState
              title={t("crm.deals.first.title")}
              detail={t("crm.deals.first.detail")}
              action={
                <Button
                  variant="primary"
                  icon={<Plus className="size-icon" aria-hidden="true" />}
                  onClick={() => setCreating(true)}
                >
                  {t("crm.deals.new")}
                </Button>
              }
            />
          </Card>
        ) : view === "open" ? (
          <div className="wk-board-wrap">
            <div className="wk-board">
              {columns.map((stage) => {
                const inStage = rows.filter((d) => d.stageId === stage.id);
                const total = money(
                  s?.openTotalsByStage.filter((x) => x.stageId === stage.id),
                  locale,
                );
                const count = s?.openByStage.find((x) => x.stageId === stage.id)?.count ?? inStage.length;
                return (
                  <section key={stage.id} className="wk-column" aria-label={stage.name}>
                    <div className="wk-column__head">
                      <h2 className="wk-column__title">
                        <bdi dir="auto">{locale === "ar" && stage.nameAr ? stage.nameAr : stage.name}</bdi>
                        <span className="wk-count">{count}</span>
                      </h2>
                      {total.value !== "—" ? (
                        <span className="text-small text-secondary">
                          {[total.value, total.others].filter(Boolean).join(" · ")}
                        </span>
                      ) : null}
                    </div>
                    {inStage.length === 0 ? (
                      <p className="wk-deal__empty">{t("crm.deals.columnEmpty")}</p>
                    ) : (
                      inStage.map((d) => <DealCard key={d.id} deal={d} locale={locale} onOpen={() => onOpen(d.id)} />)
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ) : rows.length === 0 ? (
          <Card label={t("crm.deals.title")}>
            <EmptyState title={t("crm.deals.empty.title")} detail={t("crm.deals.empty.detail")} />
          </Card>
        ) : (
          <Card flush label={t("crm.deals.title")}>
            <Table label={t("crm.deals.title")}>
              <THead>
                <tr>
                  <Th>{t("crm.col.deal")}</Th>
                  <Th>{t("crm.col.contact")}</Th>
                  <Th>{t("crm.col.stage")}</Th>
                  <Th>{t("crm.col.value")}</Th>
                </tr>
              </THead>
              <tbody>
                {rows.map((d) => (
                  <Tr key={d.id} className="cursor-pointer" onClick={() => onOpen(d.id)}>
                    <Td>
                      <bdi dir="auto" className="font-medium text-primary">
                        {d.title}
                      </bdi>
                    </Td>
                    <Td>
                      <bdi dir="auto" className="text-secondary">
                        {d.contactName ?? ""}
                      </bdi>
                    </Td>
                    <Td>
                      <Badge tone={d.status === "won" ? "success" : d.status === "lost" ? "error" : undefined}>
                        {d.status === "open" ? d.stageName : t(`crm.status.${d.status}`)}
                      </Badge>
                    </Td>
                    <Td>{d.value ? formatMoney(d.value.amountMinor, d.value.currency as Currency, locale) : "—"}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Card>
        )}
        {deals.hasNextPage ? (
          <div>
            <Button onClick={() => void deals.fetchNextPage()} disabled={deals.isFetchingNextPage}>
              {t("crm.deals.loadMore")}
            </Button>
          </div>
        ) : null}
        <FloatingSwitcher
          label={t("crm.deals.filters")}
          title={t("crm.deals.view")}
          value={view}
          onChange={setView}
          options={[
            { value: "open", label: t("crm.deals.show.open") },
            { value: "attention", label: t("crm.deals.show.attention") },
            { value: "won", label: t("crm.deals.show.won") },
            { value: "lost", label: t("crm.deals.show.lost") },
          ]}
        />
      </Page>
      <CreateDealDialog
        workspaceId={workspaceId}
        open={creating}
        pipelineId={pipeline?.id}
        onClose={() => setCreating(false)}
        onCreated={(id) => onOpen(id)}
      />
      <DealSheet
        workspaceId={workspaceId}
        dealId={dealId}
        pipelines={pipelines.data ?? []}
        onClose={() => onOpen(undefined)}
      />
    </AppShell>
  );
}

function DealCard({ deal, locale, onOpen }: { deal: Deal; locale: string; onOpen: () => void }) {
  const t = useT();
  return (
    <button type="button" className="wk-deal" onClick={onOpen}>
      <bdi dir="auto" className="wk-deal__title">
        {deal.title}
      </bdi>
      <span className="wk-deal__row">
        <bdi dir="auto" className="min-w-0 truncate">
          {deal.contactName ?? ""}
        </bdi>
        {deal.value ? (
          <span className="font-medium text-primary">
            {formatMoney(deal.value.amountMinor, deal.value.currency as Currency, locale)}
          </span>
        ) : null}
      </span>
      {deal.needsAttention ? (
        <span className="wk-deal__note" data-alert="">
          <CircleAlert aria-hidden="true" />
          {t("crm.deal.needsStep")}
        </span>
      ) : deal.nextStep ? (
        <span className="wk-deal__note">
          <Clock aria-hidden="true" />
          <bdi dir="auto" className="truncate">
            {deal.nextStep}
          </bdi>
        </span>
      ) : (
        <span className="wk-deal__note">
          <Clock aria-hidden="true" />
          <bdi dir="auto" className="truncate">
            {deal.noNextStepReason ?? ""}
          </bdi>
        </span>
      )}
    </button>
  );
}
