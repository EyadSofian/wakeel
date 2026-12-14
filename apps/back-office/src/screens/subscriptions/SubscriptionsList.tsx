import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type SubscriptionRow, SubscriptionState } from "@wakeel/contracts/browser";
import {
  Button,
  Field,
  HeaderSearch,
  SegmentedControl,
  Select,
  Table,
  Td,
  THead,
  Th,
  Tr,
  useDebounced,
} from "@wakeel/ui";
import { Search } from "lucide-react";
import { useState } from "react";
import { useMe, usePlans, useSubscriptions } from "../../api/queries";
import { useT } from "../../i18n";
import { useCursorPaging } from "../../lib/use-cursor-paging";
import { Pager } from "../../shell/Pager";
import { Empty, ErrorState, Loading, ScreenHeader } from "../../shell/States";
import { usePlanName } from "../plans/parts";
import { type DemoTarget, EndDemoDialog, ExtendDemoDialog } from "./DemoDialogs";
import { ALL_STATES, DemoEnds, STATE, StateBadge, usePeriodLine, usePlanLabel } from "./parts";

/**
 * Subscriptions: every workspace's commercial state in one list, filtered by state (including
 * demos, expiring soon and lapsed) and plan (ADR-098 §4).
 *
 * A demo is the one thing an operator acts on from the list itself: it runs out in hours, so
 * Extend demo and End demo sit on its row. Every other action lives on the workspace's page, where
 * its grants, payments and history are, so it is taken in full context.
 */
export function SubscriptionsList() {
  const t = useT();
  const me = useMe();
  const plans = usePlans();
  const nameOf = usePlanName();
  const planLabel = usePlanLabel();
  const periodLine = usePeriodLine();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim());
  // The state filter lives in the address (`?state=trialing`), so a list of demos can be linked to.
  const asked = SubscriptionState.safeParse(useSearch({ from: "/subscriptions" }).state);
  const state: SubscriptionState | "" = asked.success ? asked.data : "";
  const setState = (next: SubscriptionState | "") =>
    void navigate({ to: "/subscriptions", search: next === "" ? {} : { state: next }, replace: true });
  const [plan, setPlan] = useState("");
  const [demo, setDemo] = useState<{ action: "extend" | "end"; target: DemoTarget } | null>(null);
  const can = (p: string) => (me.data?.permissions ?? []).includes(p as never);
  const now = new Date();
  // A new search or filter starts on the first page.
  const paging = useCursorPaging(JSON.stringify([search, state, plan]));

  const list = useSubscriptions({
    ...(search === "" ? {} : { search }),
    ...(state === "" ? {} : { state }),
    ...(plan === "" ? {} : { plan }),
    ...(paging.after === undefined ? {} : { after: paging.after }),
  });
  const rows = list.data?.rows ?? [];

  const planCell = (r: SubscriptionRow) => {
    const sub = r.subscription !== null && r.subscription.status !== "cancelled" ? r.subscription : null;
    if (sub === null) return <span dir="auto">{r.trial !== null ? planLabel(r.trial.planKey) : "—"}</span>;
    return (
      <span className="flex flex-col">
        <span dir="auto">{planLabel(sub.planKey, sub.planVersion)}</span>
        <span className="text-small text-tertiary">
          {t(sub.provider === "polar" ? "subs.paidPolar" : "subs.noPayment")}
        </span>
      </span>
    );
  };
  const endsCell = (r: SubscriptionRow) =>
    r.state === "trialing" && r.trial !== null ? (
      <DemoEnds endsAt={r.trial.endsAt} now={now} />
    ) : r.subscription !== null && r.subscription.status !== "cancelled" ? (
      <span className="tabular-nums">{periodLine(r.subscription)}</span>
    ) : (
      "—"
    );
  const demoOf = (r: SubscriptionRow): DemoTarget | null =>
    r.state === "trialing" && r.trial !== null
      ? { workspaceId: r.workspaceId, workspaceName: r.workspaceName, endsAt: r.trial.endsAt }
      : null;
  const views = [
    { value: "", label: t("subs.view.all") },
    { value: "trialing", label: t("subs.view.demos") },
    { value: "active", label: t("subs.view.active") },
  ] as const;

  return (
    <>
      <ScreenHeader
        title={t("subs.title")}
        subtitle={t("subs.subtitle")}
        action={
          <HeaderSearch
            label={t("state.search")}
            value={typed}
            onChange={setTyped}
            placeholder={t("state.searchWorkspaces")}
            icon={<Search />}
          />
        }
      />
      <p className="text-small text-tertiary" dir="auto">
        {t("subs.notBilling")}
      </p>

      <div>
        <SegmentedControl
          label={t("subs.view")}
          // A state the shortcuts do not name (Lapsed, say) leaves none of them pressed.
          value={state as (typeof views)[number]["value"]}
          options={views}
          onChange={(v) => setState(v)}
        />
      </div>

      <div className="grid grid-cols-4 gap-6">
        <Field label={t("subs.filterState")}>
          {(p) => (
            <Select
              {...p}
              value={state}
              onChange={(e) => {
                setState(e.target.value as SubscriptionState | "");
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
                  <span className="sr-only">{t("subs.actions")}</span>
                </Th>
              </Tr>
            </THead>
            <tbody>
              {rows.map((r) => {
                const target = demoOf(r);
                return (
                  <Tr key={r.workspaceId}>
                    {/* A long name wraps, so the demo actions keep their place on a 1280 screen. */}
                    <Td>
                      {/* Set on the content, not the cell: the cell's own nowrap comes later in the CSS. */}
                      <span className="flex flex-col whitespace-normal">
                        {/* The name opens the workspace: one link per row instead of an "Open" column. */}
                        <Link
                          to="/workspaces/$workspaceId"
                          params={{ workspaceId: r.workspaceId }}
                          className="text-body font-medium text-primary hover:text-accent-text hover:underline"
                        >
                          {/* bdi: the name keeps its own direction but the column's alignment. */}
                          <bdi>{r.workspaceName}</bdi>
                        </Link>
                        {/* The slug reads left to right but sits at the column's start, under the name. */}
                        <span className="text-small text-tertiary">
                          <bdi dir="ltr">{r.workspaceSlug}</bdi>
                        </span>
                      </span>
                    </Td>
                    <Td>{planCell(r)}</Td>
                    <Td>
                      <StateBadge state={r.state} />
                    </Td>
                    <Td>{endsCell(r)}</Td>
                    <Td>
                      <span className="flex items-center justify-end gap-3">
                        {target !== null && can("trials.extend") ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="secondary"
                            aria-label={t("demo.extendFor", { name: r.workspaceName })}
                            onClick={() => setDemo({ action: "extend", target })}
                          >
                            {t("demo.extend")}
                          </Button>
                        ) : null}
                        {target !== null && can("trials.terminate") ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="danger"
                            aria-label={t("demo.endFor", { name: r.workspaceName })}
                            onClick={() => setDemo({ action: "end", target })}
                          >
                            {t("demo.end")}
                          </Button>
                        ) : null}
                      </span>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
          <Pager
            page={paging.page}
            hasPrevious={paging.hasPrevious}
            hasNext={list.data.hasMore}
            onPrevious={paging.previous}
            onNext={() => {
              const last = rows.at(-1);
              if (last !== undefined) paging.next(last.workspaceId);
            }}
          />
        </>
      ) : null}
      {demo?.action === "extend" ? <ExtendDemoDialog demo={demo.target} onClose={() => setDemo(null)} /> : null}
      {demo?.action === "end" ? <EndDemoDialog demo={demo.target} onClose={() => setDemo(null)} /> : null}
    </>
  );
}
