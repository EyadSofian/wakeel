import { Link } from "@tanstack/react-router";
import type { PlatformWorkspace } from "@wakeel/contracts/browser";
import { HeaderSearch, Table, Td, THead, Th, Tr, useDebounced } from "@wakeel/ui";
import { Search } from "lucide-react";
import { useState } from "react";
import { useWorkspaces } from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
import { useCursorPaging } from "../lib/use-cursor-paging";
import { Pager } from "../shell/Pager";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";

/** Trial status as a word, not a raw enum value. */
export const TRIAL_STATUS_KEY: Record<string, MessageKey> = {
  active: "trial.status.active",
  expired: "trial.status.expired",
  terminated: "trial.status.terminated",
  converted: "trial.status.converted",
};

/**
 * Workspaces: every workspace with its plan, members and trial.
 *
 * The trial columns come from a join in the query rather than a request per row, so the list costs
 * one statement however long it gets. Opening a workspace is where the actions live, because an
 * action on the wrong row is the mistake this screen is most able to cause.
 */
export function Workspaces() {
  const t = useT();
  const { formatDate } = useLocale();
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim());
  const paging = useCursorPaging(search);
  const workspaces = useWorkspaces(search, paging.after);
  const rows = workspaces.data?.workspaces ?? [];

  const trialCell = (w: PlatformWorkspace) => {
    if (w.trialStatus === null) return t("workspaces.noTrial");
    const key = TRIAL_STATUS_KEY[w.trialStatus];
    const label = key === undefined ? w.trialStatus : t(key);
    if (w.trialEndsAt === null) return label;
    return `${label} · ${formatDate(w.trialEndsAt, { dateStyle: "medium", timeStyle: "short" })}`;
  };

  return (
    <>
      <ScreenHeader
        title={t("workspaces.title")}
        subtitle={t("workspaces.subtitle")}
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

      {workspaces.isPending ? <Loading /> : null}
      {workspaces.isError ? <ErrorState error={workspaces.error} onRetry={() => void workspaces.refetch()} /> : null}

      {workspaces.isSuccess && rows.length === 0 ? (
        <Empty>{search === "" ? t("state.empty") : t("state.noResults", { term: search })}</Empty>
      ) : null}

      {workspaces.isSuccess && rows.length > 0 ? (
        <>
          <Table label={t("workspaces.title")}>
            <THead>
              <Tr>
                <Th>{t("workspaces.name")}</Th>
                <Th>{t("workspaces.slug")}</Th>
                <Th>{t("workspaces.plan")}</Th>
                <Th>{t("workspaces.members")}</Th>
                <Th>{t("workspaces.trial")}</Th>
                <Th>{t("workspaces.created")}</Th>
                <Th>
                  <span className="sr-only">{t("workspaces.open")}</span>
                </Th>
              </Tr>
            </THead>
            <tbody>
              {rows.map((w) => (
                <Tr key={w.id}>
                  <Td dir="auto">{w.name}</Td>
                  <Td dir="auto">{w.slug}</Td>
                  <Td dir="auto">{w.plan}</Td>
                  <Td className="tabular-nums">{w.memberCount}</Td>
                  <Td dir="auto">{trialCell(w)}</Td>
                  <Td className="tabular-nums">{formatDate(w.createdAt, { dateStyle: "medium" })}</Td>
                  <Td>
                    <Link to="/workspaces/$workspaceId" params={{ workspaceId: w.id }} className="text-accent-text">
                      {t("workspaces.open")}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>

          <Pager
            page={paging.page}
            hasPrevious={paging.hasPrevious}
            hasNext={workspaces.data.hasMore}
            onPrevious={paging.previous}
            onNext={() => {
              const last = rows.at(-1);
              if (last !== undefined) paging.next(last.id);
            }}
          />
        </>
      ) : null}
    </>
  );
}
