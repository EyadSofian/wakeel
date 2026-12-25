import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type Column, TableSchemaResponse } from "@wakeel/contracts/browser";
import { Button, Dialog, EmptyState, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { tablePath, useTableSchemas } from "../../api/tables";
import { useLocale } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useTablesT } from "./copy";
import { TableEditor } from "./TableEditor";
import { TableGrid } from "./TableGrid";

const listRoute = "/w/$workspaceId/b/$botId/tables";
const detailRoute = "/w/$workspaceId/b/$botId/tables/$tableId";

export function TablesScreen({
  workspaceId,
  botId,
  tableId,
}: {
  workspaceId: string;
  botId: string;
  tableId?: string;
}) {
  const crumbs = useAgentCrumbs(workspaceId, botId);
  return (
    <AppShell bar={false} workspaceId={workspaceId} botId={botId} active="Tables">
      <Page crumbs={crumbs}>
        {tableId ? (
          <TableDetail key={tableId} workspaceId={workspaceId} botId={botId} id={tableId} />
        ) : (
          <TablesList workspaceId={workspaceId} botId={botId} />
        )}
      </Page>
    </AppShell>
  );
}

function TablesList({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useTablesT();
  const { formatNumber } = useLocale();
  const list = useTableSchemas(workspaceId, botId);
  const [creating, setCreating] = useState(false);
  const client = useQueryClient();
  return (
    <>
      <PageHeader
        title={t("tables.title")}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t("tables.new")}
          </Button>
        }
      />
      {list.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : list.isError ? (
        <ProblemBanner error={list.error} />
      ) : !list.data.length ? (
        <EmptyState title={t("tables.empty.title")} detail={t("tables.empty.detail")} />
      ) : (
        <Table label={t("tables.list")}>
          <THead>
            <tr>
              <Th>{t("tables.col.name")}</Th>
              <Th>{t("tables.col.columns")}</Th>
            </tr>
          </THead>
          <tbody>
            {list.data.map((table) => (
              <Tr key={table.id}>
                <Td>
                  <Link
                    className="text-accent-text"
                    to={detailRoute}
                    params={{ workspaceId, botId, tableId: table.id }}
                  >
                    {table.name}
                  </Link>
                </Td>
                <Td>{formatNumber(table.columns.length)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {creating && (
        <TableEditor
          path={tablePath(workspaceId, botId)}
          close={() => setCreating(false)}
          saved={() => {
            setCreating(false);
            void client.invalidateQueries({ queryKey: ["tables", workspaceId, botId] });
          }}
        />
      )}
    </>
  );
}

function TableDetail({ workspaceId, botId, id }: { workspaceId: string; botId: string; id: string }) {
  const t = useTablesT();
  const root = tablePath(workspaceId, botId);
  const path = `${root}/${id}`;
  const client = useQueryClient();
  const navigate = useNavigate();
  const key = ["table", workspaceId, botId, id];
  const query = useQuery({ queryKey: key, queryFn: async () => TableSchemaResponse.parse(await api("GET", path)) });
  const [field, setField] = useState<Column | "new">();
  const [deleting, setDeleting] = useState(false);
  const remove = useMutation({
    mutationFn: (revision: string) => api("DELETE", path, undefined, { "if-match": revision }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["tables", workspaceId, botId] });
      await navigate({ to: listRoute, params: { workspaceId, botId } });
    },
  });
  const table = query.data;
  return (
    <>
      <Link to={listRoute} params={{ workspaceId, botId }} className="text-accent-text">
        {t("tables.all")}
      </Link>
      {query.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : query.isError ? (
        <ProblemBanner error={query.error} />
      ) : (
        table && (
          <>
            <PageHeader
              title={table.name}
              actions={<Button onClick={() => setDeleting(true)}>{t("tables.delete")}</Button>}
            />
            <TableGrid key={table.revision} path={path} table={table} edit={setField} add={() => setField("new")} />
            {field && (
              <TableEditor
                path={root}
                table={table}
                {...(field === "new" ? {} : { column: field })}
                close={() => setField(undefined)}
                saved={() => {
                  setField(undefined);
                  void client.invalidateQueries({ queryKey: key });
                  void client.invalidateQueries({ queryKey: ["tables", workspaceId, botId] });
                }}
              />
            )}
            {deleting && (
              <Dialog
                open
                title={t("tables.delete.title")}
                onOpenChange={(open) => {
                  if (!open) setDeleting(false);
                }}
                footer={
                  <>
                    <Button onClick={() => setDeleting(false)}>{t("tables.cancel")}</Button>
                    <Button variant="primary" disabled={remove.isPending} onClick={() => remove.mutate(table.revision)}>
                      {t("tables.delete.confirm")}
                    </Button>
                  </>
                }
              >
                <p>{t("tables.delete.body")}</p>
                {remove.isError && <ProblemBanner error={remove.error} />}
              </Dialog>
            )}
          </>
        )
      )}
    </>
  );
}
