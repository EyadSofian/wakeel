import type { Currency, Deal, Stage } from "@wakeel/contracts/browser";
import { Monogram } from "@wakeel/ui";
import { ArrowDown, ArrowUp, ChevronsUpDown, CircleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { useMe } from "../../api/inbox";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { type DealSortKey, type SortDir, sortDeals, stageProbability, weightedValue } from "./forecast";
import { formatMoney } from "./model";

const COLUMNS: { key: DealSortKey | null; label: MessageKey; numeric?: boolean }[] = [
  { key: "title", label: "crm.col.deal" },
  { key: "contact", label: "crm.col.contact" },
  { key: "stage", label: "crm.col.stage" },
  { key: "value", label: "crm.col.value", numeric: true },
  { key: "weighted", label: "crm.col.weighted", numeric: true },
  { key: null, label: "crm.col.nextStep" },
  { key: null, label: "crm.col.owner" },
  { key: "close", label: "crm.col.close" },
];

/**
 * Deals as a table (ADR-119 §4): the same records as the board, one row each, sortable by any
 * column with a value. Sorting is over the deals loaded so far; the screen says so when more exist.
 * Weighted value uses the stage's probability (see `forecast.ts`). Won and lost deals have no
 * weighted value: they are decided.
 */
export function DealsTable({
  workspaceId,
  rows,
  stages,
  onOpen,
  totals,
}: {
  workspaceId: string;
  rows: Deal[];
  /** The pipeline's open stages in order. */
  stages: Stage[];
  onOpen: (dealId: string) => void;
  /** Open and weighted value over every open deal (database totals), for the footer row. */
  totals?: { open: string; weighted: string };
}) {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe(workspaceId);
  const [sort, setSort] = useState<{ key: DealSortKey; dir: SortDir }>({ key: "value", dir: "desc" });
  const sorted = useMemo(() => sortDeals(rows, sort.key, sort.dir, stages, locale), [rows, sort, stages, locale]);
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const money = (m: { amountMinor: number; currency: string } | null) =>
    m ? formatMoney(m.amountMinor, m.currency as Currency, locale) : "—";

  const toggle = (key: DealSortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  return (
    <div className="wk-grid-wrap">
      <table className="wk-grid" aria-label={t("crm.deals.title")}>
        <thead>
          <tr>
            {COLUMNS.map((c) => {
              const active = c.key !== null && sort.key === c.key;
              return (
                <th
                  key={c.label}
                  scope="col"
                  data-numeric={c.numeric ? "true" : undefined}
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                >
                  {c.key ? (
                    <button type="button" className="wk-grid__sort" onClick={() => toggle(c.key as DealSortKey)}>
                      {t(c.label)}
                      {active ? (
                        sort.dir === "asc" ? (
                          <ArrowUp aria-hidden="true" />
                        ) : (
                          <ArrowDown aria-hidden="true" />
                        )
                      ) : (
                        <ChevronsUpDown aria-hidden="true" className="wk-grid__sort-idle" />
                      )}
                    </button>
                  ) : (
                    t(c.label)
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((d) => {
            const i = stages.findIndex((s) => s.id === d.stageId);
            const stage = stages[i];
            const owner = me.members.find((m) => m.id === d.ownerMembershipId);
            const open = d.status === "open";
            return (
              <tr
                key={d.id}
                tabIndex={0}
                onClick={() => onOpen(d.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(d.id);
                  }
                }}
              >
                <td>
                  <bdi dir="auto" className="wk-grid__title">
                    {d.title}
                  </bdi>
                </td>
                <td>
                  <bdi dir="auto" className="wk-grid__muted">
                    {d.contactName ?? "—"}
                  </bdi>
                </td>
                <td>
                  {open ? (
                    <span className="wk-grid__stage">
                      <bdi dir="auto">{locale === "ar" && stage?.nameAr ? stage.nameAr : d.stageName}</bdi>
                      {stage ? (
                        <span className="wk-grid__muted">{stageProbability(stage, i, stages.length)}%</span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="wk-grid__status" data-status={d.status}>
                      {t(`crm.status.${d.status}`)}
                    </span>
                  )}
                </td>
                <td data-numeric="true" className="wk-grid__strong">
                  {money(d.value)}
                </td>
                <td data-numeric="true" className="wk-grid__muted">
                  {open ? money(weightedValue(d.value, d.stageId, stages)) : "—"}
                </td>
                <td className="wk-grid__wide">
                  {open && d.needsAttention ? (
                    <span className="wk-grid__alert">
                      <CircleAlert aria-hidden="true" />
                      {t("crm.deal.needsStep")}
                    </span>
                  ) : (
                    <bdi dir="auto" className="wk-grid__muted">
                      {d.nextStep ?? d.noNextStepReason ?? "—"}
                    </bdi>
                  )}
                </td>
                <td>
                  {owner?.name ? (
                    <span className="wk-grid__owner" title={owner.name}>
                      <Monogram name={owner.name} shape="round" />
                      <span className="sr-only">{owner.name}</span>
                    </span>
                  ) : (
                    <span className="wk-grid__muted">—</span>
                  )}
                </td>
                <td className="wk-grid__muted">
                  {d.expectedCloseOn ? dateFmt.format(new Date(`${d.expectedCloseOn}T00:00:00`)) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
        {totals ? (
          <tfoot>
            <tr>
              <th scope="row" colSpan={3} title={t("crm.forecast.help")}>
                {t("crm.table.totals")}
              </th>
              <td data-numeric="true" className="wk-grid__strong">
                {totals.open || "—"}
              </td>
              <td data-numeric="true" className="wk-grid__strong">
                {totals.weighted || "—"}
              </td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
