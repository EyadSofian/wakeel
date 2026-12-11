import { Link } from "@tanstack/react-router";
import { Button, Field, Input, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { type PlatformWorkspace, useWorkspaces } from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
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
  const [search, setSearch] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);

  const workspaces = useWorkspaces(search, cursors.at(-1));
  const rows = workspaces.data?.workspaces ?? [];

  const onSearch = (next: string) => {
    setSearch(next);
    setCursors([]);
  };

  const trialCell = (w: PlatformWorkspace) => {
    if (w.trialStatus === null) return t("workspaces.noTrial");
    const key = TRIAL_STATUS_KEY[w.trialStatus];
    const label = key === undefined ? w.trialStatus : t(key);
    if (w.trialEndsAt === null) return label;
    return `${label} · ${formatDate(new Date(w.trialEndsAt), { dateStyle: "medium", timeStyle: "short" })}`;
  };

  return (
    <>
      <ScreenHeader title={t("workspaces.title")} subtitle={t("workspaces.subtitle")} />

      <div className="bo-toolbar">
        <Field label={t("state.search")}>
          {(p) => (
            <Input
              {...p}
              type="search"
              value={search}
              placeholder={t("state.searchWorkspaces")}
              onChange={(e) => onSearch(e.target.value)}
            />
          )}
        </Field>
        {search === "" ? null : (
          <Button type="button" variant="secondary" onClick={() => onSearch("")}>
            {t("state.clear")}
          </Button>
        )}
      </div>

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
                  <Td className="bo-num">{w.memberCount}</Td>
                  <Td dir="auto">{trialCell(w)}</Td>
                  <Td className="bo-num">{formatDate(new Date(w.createdAt), { dateStyle: "medium" })}</Td>
                  <Td>
                    <Link to="/workspaces/$workspaceId" params={{ workspaceId: w.id }} className="text-accent-text">
                      {t("workspaces.open")}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>

          <div className="bo-pager">
            <Button
              type="button"
              variant="secondary"
              disabled={cursors.length === 0}
              onClick={() => setCursors((c) => c.slice(0, -1))}
            >
              {t("state.previous")}
            </Button>
            <span className="text-micro text-secondary bo-num">{t("state.page", { page: cursors.length + 1 })}</span>
            <Button
              type="button"
              variant="secondary"
              disabled={workspaces.data.hasMore !== true}
              onClick={() => {
                const last = rows.at(-1);
                if (last !== undefined) setCursors((c) => [...c, last.id]);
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
