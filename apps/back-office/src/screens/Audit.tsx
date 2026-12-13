import { Link } from "@tanstack/react-router";
import { Button, Field, Input, Select, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { useAudit, useAuditFacets } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { useCursorPaging } from "../lib/use-cursor-paging";
import { Pager } from "../shell/Pager";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";
import {
  type AuditFilters,
  auditQuery,
  EMPTY_AUDIT_FILTERS,
  hasAuditFilters,
  workspaceIdProblem,
} from "./audit-filters";

/**
 * The audit log: every administrative change, newest first, paged and filterable (ADR-103 §7).
 *
 * Each entry names who acted and the permission they used, not only what they did, so an entry says
 * by what authority. There is no edit and no delete — the api has no route for either — and the
 * screen says so, because a log that can be edited is not a log.
 *
 * Paging is a keyset on the last entry's id, scoped to the filters: changing a filter starts on the
 * first page. Addresses are not here. The entries store a keyed hash of the caller's IP and never
 * the address, and the `before`/`after` payloads are written already redacted.
 */
export function Audit() {
  const t = useT();
  const { formatDate } = useLocale();
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const set = (key: keyof AuditFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value }));

  const query = auditQuery(filters);
  const paging = useCursorPaging(JSON.stringify(query));
  const facets = useAuditFacets();
  const audit = useAudit(query, paging.after);
  const entries = audit.data?.entries ?? [];

  return (
    <>
      <ScreenHeader title={t("audit.title")} subtitle={t("audit.subtitle")} />
      <p className="text-micro text-tertiary" dir="auto">
        {t("audit.appendOnly")}
      </p>

      <form className="grid grid-cols-3 gap-6" aria-label={t("audit.filters")} onSubmit={(e) => e.preventDefault()}>
        <Field label={t("audit.filterActor")}>
          {(p) => (
            <Select {...p} value={filters.actor} onChange={(e) => set("actor")(e.target.value)}>
              <option value="">{t("audit.allActors")}</option>
              {(facets.data?.actors ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.email}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("audit.filterAction")}>
          {(p) => (
            <Select {...p} value={filters.action} onChange={(e) => set("action")(e.target.value)}>
              <option value="">{t("audit.allActions")}</option>
              {(facets.data?.actions ?? []).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label={t("audit.filterWorkspace")}
          {...(workspaceIdProblem(filters.workspace) ? { error: t("audit.workspaceInvalid") } : {})}
        >
          {(p) => (
            <Input
              {...p}
              dir="ltr"
              placeholder="ws_…"
              value={filters.workspace}
              onChange={(e) => set("workspace")(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("audit.filterFrom")} help={t("audit.dateHelp")}>
          {(p) => <Input {...p} type="date" value={filters.from} onChange={(e) => set("from")(e.target.value)} />}
        </Field>
        <Field label={t("audit.filterTo")}>
          {(p) => <Input {...p} type="date" value={filters.to} onChange={(e) => set("to")(e.target.value)} />}
        </Field>
      </form>
      {hasAuditFilters(filters) ? (
        <div>
          <Button type="button" variant="secondary" onClick={() => setFilters(EMPTY_AUDIT_FILTERS)}>
            {t("audit.clear")}
          </Button>
        </div>
      ) : null}

      {audit.isPending ? <Loading /> : null}
      {audit.isError ? <ErrorState error={audit.error} onRetry={() => void audit.refetch()} /> : null}
      {audit.isSuccess && entries.length === 0 ? (
        <Empty>{hasAuditFilters(filters) ? t("audit.noMatch") : t("state.empty")}</Empty>
      ) : null}

      {audit.isSuccess && entries.length > 0 ? (
        <>
          <Table label={t("audit.title")}>
            <THead>
              <Tr>
                <Th>{t("audit.when")}</Th>
                <Th>{t("audit.who")}</Th>
                <Th>{t("audit.action")}</Th>
                <Th>{t("audit.permission")}</Th>
                <Th>{t("audit.target")}</Th>
                <Th>{t("audit.workspace")}</Th>
              </Tr>
            </THead>
            <tbody>
              {entries.map((e) => (
                <Tr key={e.id}>
                  <Td className="tabular-nums">
                    {formatDate(e.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                  </Td>
                  <Td dir="auto">
                    <span className="block">{e.actorName}</span>
                    <span className="block text-micro text-tertiary">{e.actorEmail}</span>
                  </Td>
                  <Td dir="auto">{e.action}</Td>
                  <Td dir="auto">{e.permission}</Td>
                  <Td dir="auto" className="whitespace-normal! break-all">
                    <span className="block">{e.targetType}</span>
                    {e.targetId === null ? null : <span className="block text-micro text-tertiary">{e.targetId}</span>}
                  </Td>
                  <Td className="whitespace-normal! break-all text-micro tabular-nums">
                    {e.targetWorkspaceId === null ? (
                      "—"
                    ) : (
                      <Link to="/workspaces/$workspaceId" params={{ workspaceId: e.targetWorkspaceId }}>
                        {e.targetWorkspaceId}
                      </Link>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pager
            page={paging.page}
            hasPrevious={paging.hasPrevious}
            hasNext={audit.data.hasMore}
            onPrevious={paging.previous}
            onNext={() => {
              const last = entries.at(-1);
              if (last !== undefined) paging.next(last.id);
            }}
          />
        </>
      ) : null}
    </>
  );
}
