import { Link } from "@tanstack/react-router";
import { Button, Card, EmptyState, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { useKnowledgeBase, useKnowledgeBases } from "../../api/knowledge";
import { useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { KnowledgeDetail } from "./screen/KnowledgeDetail";
import { NewBase } from "./screen/NewBase";
import { More, Pending } from "./screen/shared";

const detail = "/w/$workspaceId/b/$botId/knowledge/$kbId" as const;

export function KnowledgeScreen({ workspaceId, botId, kbId }: { workspaceId: string; botId: string; kbId?: string }) {
  const base = useKnowledgeBase(workspaceId, botId, kbId);
  const bases = useKnowledgeBases(workspaceId, botId);
  const rows = bases.data?.pages.flatMap((p) => p.data) ?? [];
  const [adding, setAdding] = useState(false);
  const crumbs = useAgentCrumbs(workspaceId, botId);
  const t = useT();
  return (
    <AppShell bar={false} active="Knowledge" workspaceId={workspaceId} botId={botId}>
      <Page crumbs={crumbs}>
        {!kbId ? (
          <>
            <PageHeader
              title={t("knowledge.title")}
              actions={
                <Button variant="primary" onClick={() => setAdding(true)}>
                  {t("knowledge.newBase")}
                </Button>
              }
            />
            {bases.isError ? (
              <ProblemBanner error={bases.error} />
            ) : bases.isPending ? (
              <Pending />
            ) : !rows.length ? (
              <Card>
                <EmptyState title={t("knowledge.empty.title")} detail={t("knowledge.empty.detail")} />
              </Card>
            ) : (
              <Table label={t("knowledge.bases")}>
                <THead>
                  <tr>
                    <Th>{t("knowledge.col.name")}</Th>
                    <Th>{t("knowledge.col.embeddingModel")}</Th>
                  </tr>
                </THead>
                <tbody>
                  {rows.map((b) => (
                    <Tr key={b.id}>
                      <Td>
                        <Link
                          className="text-accent-text"
                          dir="auto"
                          to={detail}
                          params={{ workspaceId, botId, kbId: b.id }}
                        >
                          {b.name}
                        </Link>
                      </Td>
                      <Td>{b.embeddingModel}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
            <More next={bases.hasNextPage} busy={bases.isFetchingNextPage} load={() => void bases.fetchNextPage()} />
            {adding && <NewBase workspaceId={workspaceId} botId={botId} close={() => setAdding(false)} />}
          </>
        ) : base.isError ? (
          <ProblemBanner error={base.error} />
        ) : base.data ? (
          <KnowledgeDetail workspaceId={workspaceId} botId={botId} key={base.data.id} base={base.data} />
        ) : (
          <Pending />
        )}
      </Page>
    </AppShell>
  );
}
