import type { Currency, Deal, Pipeline } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Select, Skeleton } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useDealSummary, useDeals, usePipelines } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CreateDealDialog } from "./CreateDealDialog";
import { DealSheet } from "./DealSheet";
import { formatMoney } from "./model";

type Show = "open" | "won" | "lost";

/**
 * Deals (ADR-115 §2): one column per open stage with the figures the database computed over every
 * deal, not over the page on screen. Won and Lost show as lists. A deal opens in a side sheet.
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
  const [show, setShow] = useState<Show>("open");
  const [attention, setAttention] = useState(false);
  const [creating, setCreating] = useState(false);
  const pipeline: Pipeline | undefined =
    pipelines.data?.find((p) => p.id === picked) ?? pipelines.data?.find((p) => p.isDefault) ?? pipelines.data?.[0];
  const deals = useDeals(workspaceId, {
    ...(pipeline ? { pipelineId: pipeline.id } : {}),
    status: show,
    ...(attention ? { needsAttention: true } : {}),
  });
  const summary = useDealSummary(workspaceId, pipeline?.id);
  const rows = useMemo(() => deals.data?.pages.flatMap((p) => p.data) ?? [], [deals.data]);
  const columns = (pipeline?.stages ?? []).filter((s) => s.kind === "open" && !s.archived);

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("crm.deals.title")}
          description={t("crm.deals.description")}
          actions={
            <>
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
              <Button
                variant="primary"
                icon={<Plus className="size-icon" aria-hidden="true" />}
                onClick={() => setCreating(true)}
              >
                {t("crm.deals.new")}
              </Button>
            </>
          }
        />
        {pipelines.isError ? <ProblemBanner error={pipelines.error} /> : null}
        <div className="wk-stats">
          <Stat label={t("crm.stats.open")} value={summary.data ? String(summary.data.open) : undefined} />
          <Stat
            label={t("crm.stats.attention")}
            value={summary.data ? String(summary.data.needsAttention) : undefined}
            tone={summary.data && summary.data.needsAttention > 0 ? "warning" : undefined}
          />
          <Stat
            label={t("crm.stats.value")}
            value={summary.data ? (summary.data.openTotals.length ? undefined : "—") : undefined}
            lines={summary.data?.openTotals.map((m) => formatMoney(m.amountMinor, m.currency as Currency, locale))}
          />
          <Stat
            label={t("crm.stats.won30")}
            value={summary.data ? (summary.data.wonLast30Days.length ? undefined : "—") : undefined}
            lines={summary.data?.wonLast30Days.map((m) => formatMoney(m.amountMinor, m.currency as Currency, locale))}
          />
        </div>
        <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0" aria-label={t("crm.deals.filters")}>
          {(["open", "won", "lost"] as const).map((s) => (
            <Chip key={s} on={show === s} onClick={() => setShow(s)}>
              {t(`crm.deals.show.${s}`)}
            </Chip>
          ))}
          <Chip on={attention} onClick={() => setAttention((a) => !a)}>
            {t("crm.deals.attentionOnly")}
          </Chip>
        </fieldset>
        {deals.isError ? (
          <ProblemBanner error={deals.error} />
        ) : deals.isPending || !pipeline ? (
          <div className="wk-board" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="wk-column">
                <Skeleton className="h-4 w-11" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        ) : show === "open" && !attention ? (
          <div className="wk-board-wrap">
            <div className="wk-board">
              {columns.map((stage) => {
                const inStage = rows.filter((d) => d.stageId === stage.id);
                const money = summary.data?.openTotalsByStage.filter((x) => x.stageId === stage.id) ?? [];
                const count = summary.data?.openByStage.find((x) => x.stageId === stage.id)?.count ?? inStage.length;
                return (
                  <section key={stage.id} className="wk-column" aria-label={stage.name}>
                    <div className="wk-column__head">
                      <h2 className="m-0 text-body font-medium text-primary">
                        <bdi dir="auto">{stage.name}</bdi> <span className="text-secondary">{count}</span>
                      </h2>
                      <span className="text-small text-secondary">
                        {money.map((m) => formatMoney(m.amountMinor, m.currency as Currency, locale)).join(" · ")}
                      </span>
                    </div>
                    {inStage.length === 0 ? (
                      <p className="m-0 px-1 text-small text-tertiary">{t("crm.deals.columnEmpty")}</p>
                    ) : (
                      inStage.map((d) => <DealCard key={d.id} deal={d} locale={locale} onOpen={() => onOpen(d.id)} />)
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ) : rows.length === 0 ? (
          <div className="wk-dashboard-table">
            <EmptyState title={t("crm.deals.empty.title")} detail={t("crm.deals.empty.detail")} />
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-lg border border-hairline bg-surface p-0">
            {rows.map((d) => (
              <li key={d.id}>
                <button type="button" className="wk-task-row w-full text-start" onClick={() => onOpen(d.id)}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <bdi dir="auto" className="truncate text-body text-primary">
                      {d.title}
                    </bdi>
                    <bdi dir="auto" className="truncate text-small text-secondary">
                      {d.contactName ?? ""}
                    </bdi>
                  </span>
                  <span className="text-small text-secondary">
                    {d.value ? formatMoney(d.value.amountMinor, d.value.currency as Currency, locale) : ""}
                  </span>
                  <Badge tone={d.status === "won" ? "success" : "error"}>{t(`crm.status.${d.status}`)}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
        {deals.hasNextPage ? (
          <Button onClick={() => void deals.fetchNextPage()} disabled={deals.isFetchingNextPage}>
            {t("crm.deals.loadMore")}
          </Button>
        ) : null}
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

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`rounded-full border border-hairline px-3 py-1 text-small ${on ? "bg-accent-subtle text-accent-text" : "bg-surface text-secondary"}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Stat({
  label,
  value,
  lines,
  tone,
}: {
  label: string;
  value?: string | undefined;
  lines?: string[] | undefined;
  tone?: "warning" | undefined;
}) {
  return (
    <div className="wk-stat">
      <span className="text-small text-secondary">{label}</span>
      {value === undefined && lines === undefined ? (
        <Skeleton className="h-5 w-11" />
      ) : value !== undefined ? (
        <span className={`text-heading ${tone === "warning" ? "text-warning" : "text-primary"}`}>{value}</span>
      ) : (
        (lines ?? []).map((l) => (
          <span key={l} className="text-title text-primary">
            {l}
          </span>
        ))
      )}
    </div>
  );
}

function DealCard({ deal, locale, onOpen }: { deal: Deal; locale: string; onOpen: () => void }) {
  const t = useT();
  return (
    <button type="button" className="wk-deal" onClick={onOpen}>
      <bdi dir="auto" className="text-body font-medium text-primary">
        {deal.title}
      </bdi>
      <bdi dir="auto" className="text-small text-secondary">
        {deal.contactName ?? ""}
      </bdi>
      <span className="wk-deal__meta">
        {deal.value ? (
          <span className="text-small text-primary">
            {formatMoney(deal.value.amountMinor, deal.value.currency as Currency, locale)}
          </span>
        ) : null}
        {deal.needsAttention ? <Badge tone="warning">{t("crm.deal.needsStep")}</Badge> : null}
      </span>
      {deal.nextStep ? (
        <bdi dir="auto" className="truncate text-small text-secondary">
          {deal.nextStep}
        </bdi>
      ) : null}
    </button>
  );
}
