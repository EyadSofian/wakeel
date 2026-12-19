import type { Currency, Deal, Pipeline, Stage } from "@wakeel/contracts/browser";
import { Button, EmptyState, Monogram, Select, Skeleton, useDebounced } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { CircleAlert, Clock, Kanban, Plus, Rows3, Search, User } from "lucide-react";
import { type DragEvent, type KeyboardEvent, useMemo, useState } from "react";
import { useDealSummary, useDeals, useMoveDeal, usePipelines } from "../../api/crm";
import { useMe } from "../../api/inbox";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateDealDialog } from "./CreateDealDialog";
import { DealSheet } from "./DealSheet";
import { DealsTable } from "./DealsTable";
import { stageProbability, weightedTotals } from "./forecast";
import {
  daysInStage,
  formatMoney,
  formatMoneyShort,
  neighbourStage,
  requirementNames,
  withPendingMoves,
} from "./model";

type View = "open" | "attention" | "won" | "lost";
type Layout = "board" | "table";

/** The layout a person last chose, kept in this browser. */
const LAYOUT_KEY = "wakeel-deals-layout";
function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "table" ? "table" : "board";
  } catch {
    return "board";
  }
}

const VIEWS: {
  value: View;
  key: "crm.deals.show.open" | "crm.deals.show.attention" | "crm.deals.show.won" | "crm.deals.show.lost";
}[] = [
  { value: "open", key: "crm.deals.show.open" },
  { value: "attention", key: "crm.deals.show.attention" },
  { value: "won", key: "crm.deals.show.won" },
  { value: "lost", key: "crm.deals.show.lost" },
];

/** The first total is the figure; any others (another currency) follow it, never summed. */
function money(totals: { currency: string; amountMinor: number }[] | undefined, locale: string, short = false) {
  const [first, ...rest] = totals ?? [];
  const show = short ? formatMoneyShort : formatMoney;
  return {
    value: first ? show(first.amountMinor, first.currency as Currency, locale) : "—",
    others: rest.map((m) => show(m.amountMinor, m.currency as Currency, locale)).join(" · "),
  };
}

/** The MIME type a dragged deal travels under, so a drop from anywhere else is ignored. */
const DEAL_DRAG = "application/x-wakeelk-deal";

/**
 * Deals (ADR-115 §2, ADR-119 §4): a working board, not a dashboard. One toolbar, a slim strip of
 * figures (from the database over every deal, not the page on screen), then the stages edge to edge.
 * Deals move between stages by drag and drop or with Shift and an arrow key; stage requirements
 * still apply, and a refused move goes back with the reason above the board.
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
  const move = useMoveDeal(workspaceId);
  const [pending, setPending] = useState<Record<string, string>>({});
  const fetched = useMemo(() => deals.data?.pages.flatMap((p) => p.data) ?? [], [deals.data]);
  const rows = useMemo(() => withPendingMoves(fetched, pending), [fetched, pending]);
  const columns = (pipeline?.stages ?? []).filter((s) => s.kind === "open" && !s.archived);
  const s = summary.data;
  const _open = money(s?.openTotals, locale, true);
  // The forecast for every open deal in the pipeline, from the database totals (not the loaded page).
  const openTotal = money(s?.openTotals, locale);
  const weightedTotal = money(weightedTotals(columns, s?.openTotalsByStage ?? []), locale);
  const [layout, setLayout] = useState<Layout>(readLayout);
  const pickLayout = (next: Layout) => {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      // Without storage the choice lasts for this page only.
    }
  };
  // Only open deals have a board; the other views (no next step, won, lost) are always a table.
  const asTable = view !== "open" || layout === "table";

  const moveTo = (deal: Deal, toStageId: string) => {
    if (deal.stageId === toStageId) return;
    setPending((p) => ({ ...p, [deal.id]: toStageId }));
    move.mutate(
      { deal, toStageId },
      {
        // Either way the board refetches (useCrmWrite); the pending move is dropped once it has.
        onSettled: () =>
          setPending((p) => {
            const { [deal.id]: _done, ...rest } = p;
            return rest;
          }),
      },
    );
  };

  const refusal = move.error instanceof ApiError ? move.error.problem : null;
  const missing =
    refusal?.code === "deal_stage_requirements"
      ? requirementNames(refusal.params?.["missing"]?.split(", ") ?? [], t)
      : "";

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <div className="wk-deals">
        <header className="wk-deals__bar">
          <div className="wk-deals__heading">
            <h1 className="wk-deals__title">{t("crm.deals.title")}</h1>
          </div>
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
          <div className="wk-seg" role="radiogroup" aria-label={t("crm.deals.view")}>
            {VIEWS.map((v) => (
              // biome-ignore lint/a11y/useSemanticElements: a segmented control styled as one strip
              <button
                key={v.value}
                type="button"
                role="radio"
                aria-checked={view === v.value}
                className="wk-seg__item"
                onClick={() => setView(v.value)}
              >
                {t(v.key)}
                {v.value === "open" && s ? <span className="wk-seg__count">{s.open}</span> : null}
                {v.value === "attention" && s && s.needsAttention > 0 ? (
                  <span className="wk-seg__count">{s.needsAttention}</span>
                ) : null}
              </button>
            ))}
          </div>
          <span className="wk-deals__spacer" />
          {view === "open" ? (
            <div className="wk-seg" role="radiogroup" aria-label={t("crm.layout.label")}>
              {(["board", "table"] as const).map((l) => (
                // biome-ignore lint/a11y/useSemanticElements: a segmented control styled as one strip
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={layout === l}
                  className="wk-seg__item"
                  onClick={() => pickLayout(l)}
                >
                  {l === "board" ? <Kanban aria-hidden="true" /> : <Rows3 aria-hidden="true" />}
                  {t(l === "board" ? "crm.layout.board" : "crm.layout.table")}
                </button>
              ))}
            </div>
          ) : null}
          <label className="wk-deals__search">
            <Search aria-hidden="true" />
            <span className="sr-only">{t("crm.deals.search")}</span>
            <input
              type="search"
              placeholder={t("crm.deals.search")}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              dir="auto"
            />
          </label>
          <Button
            variant="primary"
            icon={<Plus className="size-icon" aria-hidden="true" />}
            onClick={() => setCreating(true)}
          >
            {t("crm.deals.new")}
          </Button>
        </header>

        {pipelines.isError ? <ProblemBanner error={pipelines.error} /> : null}
        {move.isError ? (
          <div className="wk-deals__notice">
            {missing ? (
              <p role="alert" className="wk-deals__refusal">
                <CircleAlert aria-hidden="true" />
                {t("crm.board.refused", { missing })}
              </p>
            ) : (
              <ProblemBanner error={move.error} />
            )}
          </div>
        ) : null}

        <div className="wk-deals__body">
          {deals.isError ? (
            <div className="p-7">
              <ProblemBanner error={deals.error} />
            </div>
          ) : deals.isPending || !pipeline ? (
            <div className="wk-board" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="wk-column">
                  <Skeleton className="h-5 w-11" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ))}
            </div>
          ) : view === "open" && s?.open === 0 && !search ? (
            <div className="wk-deals__empty">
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
            </div>
          ) : view === "open" && !asTable ? (
            <Board
              workspaceId={workspaceId}
              columns={columns}
              rows={rows}
              summary={s}
              onOpen={onOpen}
              onMove={moveTo}
            />
          ) : rows.length === 0 ? (
            <div className="wk-deals__empty">
              <EmptyState title={t("crm.deals.empty.title")} detail={t("crm.deals.empty.detail")} />
            </div>
          ) : (
            <>
              <DealsTable
                workspaceId={workspaceId}
                rows={rows}
                stages={columns}
                onOpen={onOpen}
                {...(view === "open" && s
                  ? {
                      totals: {
                        open: [openTotal.value, openTotal.others].filter(Boolean).join(" · "),
                        weighted: [weightedTotal.value, weightedTotal.others].filter(Boolean).join(" · "),
                      },
                    }
                  : {})}
              />
              {deals.hasNextPage ? (
                <p className="wk-deals__partial">{t("crm.table.partial", { n: String(rows.length) })}</p>
              ) : null}
            </>
          )}
          {deals.hasNextPage ? (
            <div className="px-7 pb-7">
              <Button onClick={() => void deals.fetchNextPage()} disabled={deals.isFetchingNextPage}>
                {t("crm.deals.loadMore")}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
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

type Summary = ReturnType<typeof useDealSummary>["data"];

function Board({
  workspaceId,
  columns,
  rows,
  summary,
  onOpen,
  onMove,
}: {
  workspaceId: string;
  columns: Stage[];
  rows: Deal[];
  summary: Summary;
  onOpen: (dealId: string) => void;
  onMove: (deal: Deal, toStageId: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe(workspaceId);
  const [dragging, setDragging] = useState<string | undefined>();
  const [over, setOver] = useState<string | undefined>();
  const now = useMemo(() => new Date(), []);
  const byId = useMemo(() => new Map(rows.map((d) => [d.id, d])), [rows]);

  const drop = (e: DragEvent, stageId: string) => {
    e.preventDefault();
    setOver(undefined);
    const deal = byId.get(e.dataTransfer.getData(DEAL_DRAG));
    if (deal) onMove(deal, stageId);
  };

  const keyMove = (e: KeyboardEvent, deal: Deal) => {
    if (!e.shiftKey || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    e.preventDefault();
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const forward = (e.key === "ArrowRight") !== rtl;
    const to = neighbourStage(columns, deal.stageId, forward ? "next" : "previous");
    if (to) onMove(deal, to.id);
  };

  return (
    <div className="wk-board" aria-describedby="wk-board-help">
      <p id="wk-board-help" className="sr-only">
        {t("crm.board.help")}
      </p>
      {columns.map((stage, index) => {
        const inStage = rows.filter((d) => d.stageId === stage.id);
        const total = money(
          summary?.openTotalsByStage.filter((x) => x.stageId === stage.id),
          locale,
        );
        const count = summary?.openByStage.find((x) => x.stageId === stage.id)?.count ?? inStage.length;
        const name = locale === "ar" && stage.nameAr ? stage.nameAr : stage.name;
        return (
          <section
            key={stage.id}
            className="wk-column"
            data-over={over === stage.id ? "true" : undefined}
            aria-label={name}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DEAL_DRAG)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== stage.id) setOver(stage.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined);
            }}
            onDrop={(e) => drop(e, stage.id)}
          >
            <header className="wk-column__head">
              <h2 className="wk-column__title">
                <bdi dir="auto" className="truncate">
                  {name}
                </bdi>
                <span className="wk-count">{count}</span>
              </h2>
              <span className="wk-column__total">
                <span>{total.value === "—" ? "" : [total.value, total.others].filter(Boolean).join(" · ")}</span>
                <span className="wk-column__chance" title={t("crm.forecast.help")}>
                  {stageProbability(stage, index, columns.length)}%
                </span>
              </span>
            </header>
            <ul className="wk-column__list">
              {inStage.length === 0 ? (
                <li className="wk-deal__empty">{t("crm.deals.columnEmpty")}</li>
              ) : (
                inStage.map((d) => {
                  const owner = me.members.find((m) => m.id === d.ownerMembershipId);
                  return (
                    <li key={d.id}>
                      <DealCard
                        deal={d}
                        locale={locale}
                        days={daysInStage(d, now)}
                        owner={owner?.name ?? undefined}
                        dragging={dragging === d.id}
                        onOpen={() => onOpen(d.id)}
                        onKeyDown={(e) => keyMove(e, d)}
                        onDragStart={(e) => {
                          e.dataTransfer.setData(DEAL_DRAG, d.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDragging(d.id);
                        }}
                        onDragEnd={() => {
                          setDragging(undefined);
                          setOver(undefined);
                        }}
                      />
                    </li>
                  );
                })
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function DealCard({
  deal,
  locale,
  days,
  owner,
  dragging,
  onOpen,
  onKeyDown,
  onDragStart,
  onDragEnd,
}: {
  deal: Deal;
  locale: string;
  days: number;
  owner: string | undefined;
  dragging: boolean;
  onOpen: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className="wk-deal"
      draggable
      data-dragging={dragging ? "true" : undefined}
      aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight"
      onClick={onOpen}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <bdi dir="auto" className="wk-deal__title">
        {deal.title}
      </bdi>
      {deal.contactName ? (
        <span className="wk-deal__line">
          <User aria-hidden="true" />
          <bdi dir="auto" className="truncate">
            {deal.contactName}
          </bdi>
        </span>
      ) : null}
      {deal.needsAttention ? (
        <span className="wk-deal__line" data-alert="">
          <CircleAlert aria-hidden="true" />
          {t("crm.deal.needsStep")}
        </span>
      ) : deal.nextStep || deal.noNextStepReason ? (
        <span className="wk-deal__line">
          <Clock aria-hidden="true" />
          <bdi dir="auto" className="truncate">
            {deal.nextStep ?? deal.noNextStepReason}
          </bdi>
        </span>
      ) : null}
      <span className="wk-deal__foot">
        <span className="wk-deal__value" data-empty={deal.value ? undefined : ""}>
          {deal.value
            ? formatMoney(deal.value.amountMinor, deal.value.currency as Currency, locale)
            : t("crm.deal.noValue")}
        </span>
        <span className="wk-deal__age" title={t("crm.board.daysInStage", { n: String(days) })}>
          {t("crm.board.days", { n: String(days) })}
        </span>
        {owner ? (
          <span className="wk-deal__owner" title={owner}>
            <Monogram name={owner} shape="round" />
          </span>
        ) : null}
      </span>
    </button>
  );
}
