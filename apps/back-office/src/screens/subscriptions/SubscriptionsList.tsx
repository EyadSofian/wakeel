import { Link } from "@tanstack/react-router";
import type { SubscriptionRow, SubscriptionState } from "@wakeel/contracts/browser";
import { Button, Field, HeaderSearch, Select, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { Search } from "lucide-react";
import { useState } from "react";
import { usePlans, useSubscriptions } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../../shell/States";
import { usePlanName } from "../plans/parts";
import { ALL_STATES, STATE, StateBadge, usePlanLabel } from "./parts";

/**
 * Subscriptions: every workspace's commercial state in one list, filtered by state (including
 * trialing, expiring soon and lapsed) and plan (ADR-098 §4). The actions live on the workspace's
 * page, where its trial, grants and history are, so an action is always taken in full context.
 */
export function SubscriptionsList() {
  const t = useT();
  const { formatDate } = useLocale();
  const plans = usePlans();
  const nameOf = usePlanName();
  const planLabel = usePlanLabel();
  const [search, setSearch] = useState("");
  const [state, setState] = useState<SubscriptionState | "">("");
  const [plan, setPlan] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);

  const list = useSubscriptions({
    ...(search === "" ? {} : { search }),
    ...(state === "" ? {} : { state }),
    ...(plan === "" ? {} : { plan }),
    ...(cursors.length === 0 ? {} : { after: cursors.at(-1) }),
  });
  const rows = list.data?.rows ?? [];
  const reset = () => setCursors([]);
  const date = (d: Date) => formatDate(d, { dateStyle: "medium" });

  const planCell = (r: SubscriptionRow) =>
    r.subscription !== null && r.subscription.status !== "cancelled"
      ? planLabel(r.subscription.planKey, r.subscription.planVersion)
      : r.trial !== null
        ? planLabel(r.trial.planKey)
        : "—";
  const endsCell = (r: SubscriptionRow) =>
    r.state === "trialing" && r.trial !== null
      ? t("subs.trialEnds", { date: date(r.trial.endsAt) })
      : r.subscription !== null && r.subscription.status !== "cancelled"
        ? date(r.subscription.currentPeriodEnd)
        : "—";

  return (
    <>
      <ScreenHeader
        title={t("subs.title")}
        subtitle={t("subs.subtitle")}
        action={
          <HeaderSearch
            label={t("state.search")}
            value={search}
            onChange={(v) => {
              setSearch(v);
              reset();
            }}
            placeholder={t("state.searchWorkspaces")}
            icon={<Search />}
          />
        }
      />
      <p className="text-small text-tertiary" dir="auto">
        {t("subs.notBilling")}
      </p>

      <div className="grid grid-cols-4 gap-6">
        <Field label={t("subs.filterState")}>
          {(p) => (
            <Select
              {...p}
              value={state}
              onChange={(e) => {
                setState(e.target.value as SubscriptionState | "");
                reset();
              }}
            >
              <option value="">{t("subs.allStates")}</option>
              {ALL_STATES.map((s) => (
                <option key={s} value={s}>
                  {t(STATE[s].key)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("subs.filterPlan")}>
          {(p) => (
            <Select
              {...p}
              value={plan}
              onChange={(e) => {
                setPlan(e.target.value);
                reset();
              }}
            >
              <option value="">{t("subs.allPlans")}</option>
              {(plans.data ?? []).map((f) => (
                <option key={f.key} value={f.key}>
                  {nameOf(f.published ?? f.latest)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      {list.isPending ? <Loading /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isSuccess && rows.length === 0 ? <Empty>{t("subs.empty")}</Empty> : null}
      {list.isSuccess && rows.length > 0 ? (
        <>
          <Table label={t("subs.title")}>
            <THead>
              <Tr>
                <Th>{t("workspaces.name")}</Th>
                <Th>{t("subs.plan")}</Th>
                <Th>{t("subs.state")}</Th>
                <Th>{t("subs.ends")}</Th>
                <Th>
                  <span className="sr-only">{t("workspaces.open")}</span>
                </Th>
              </Tr>
            </THead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.workspaceId}>
                  <Td>
                    <span className="flex flex-col">
                      {/* bdi: the name keeps its own direction but the column's alignment. */}
                      <span className="text-body font-medium text-primary">
                        <bdi>{r.workspaceName}</bdi>
                      </span>
                      <span className="text-small text-tertiary" dir="ltr">
                        {r.workspaceSlug}
                      </span>
                    </span>
                  </Td>
                  <Td dir="auto">{planCell(r)}</Td>
                  <Td>
                    <StateBadge state={r.state} />
                  </Td>
                  <Td className="tabular-nums">{endsCell(r)}</Td>
                  <Td>
                    <Link
                      to="/workspaces/$workspaceId"
                      params={{ workspaceId: r.workspaceId }}
                      className="text-accent-text"
                    >
                      {t("workspaces.open")}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={cursors.length === 0}
              onClick={() => setCursors((c) => c.slice(0, -1))}
            >
              {t("state.previous")}
            </Button>
            <span className="text-micro text-secondary">{t("state.page", { page: cursors.length + 1 })}</span>
            <Button
              type="button"
              variant="secondary"
              disabled={list.data.hasMore !== true}
              onClick={() => {
                const last = rows.at(-1);
                if (last !== undefined) setCursors((c) => [...c, last.workspaceId]);
              }}
            >
              {t("state.next")}
            </Button>
          </div>
        </>
      ) : null}
    </>
  );
}
