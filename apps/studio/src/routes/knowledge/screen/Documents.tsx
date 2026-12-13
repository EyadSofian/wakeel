// The Documents tab: every parsed document of a base and its status.
import { KnowledgeDocumentSummary } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { useKnowledgePage } from "../../../api/knowledge";
import { localiseProblem, type MessageKey, useLocale, type useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { AccessBadge } from "../DocumentAccess";
import { fixFor } from "../SourceCard";
import { DocumentDetail } from "./DocumentDetail";
import { More, Pending } from "./shared";

const DOCUMENT_STATUS: Record<string, MessageKey> = {
  pending: "knowledge.documents.status.pending",
  parsing: "knowledge.documents.status.parsing",
  indexing: "knowledge.documents.status.indexing",
  ready: "knowledge.documents.status.ready",
  failed: "knowledge.documents.status.failed",
};

/** Known statuses read from the catalogue; anything newer shows as the API wrote it. */
function displayStatus(status: string, t: ReturnType<typeof useT>) {
  const key = DOCUMENT_STATUS[status];
  return key ? t(key) : status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ");
}

export function Documents({ path }: { path: string }) {
  const { t, formatNumber, locale } = useLocale();
  const [id, setId] = useState<string>();
  const documents = useKnowledgePage(`${path}/documents`, (raw) => KnowledgeDocumentSummary.parse(raw), true, true);
  const rows = documents.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <>
      {documents.isError ? (
        <ProblemBanner error={documents.error} />
      ) : documents.isPending ? (
        <Pending />
      ) : !rows.length ? (
        <EmptyState title={t("knowledge.documents.empty.title")} detail={t("knowledge.documents.empty.detail")} />
      ) : (
        <Table label={t("knowledge.documents.label")}>
          <THead>
            <tr>
              <Th>{t("knowledge.documents.col.document")}</Th>
              <Th>{t("knowledge.documents.col.status")}</Th>
              <Th>{t("knowledge.documents.col.access")}</Th>
              <Th>{t("knowledge.documents.col.language")}</Th>
              <Th>{t("knowledge.documents.col.tokens")}</Th>
              <Th>{t("knowledge.documents.col.quality")}</Th>
            </tr>
          </THead>
          <tbody>
            {rows.map((d) => (
              <Tr key={d.id}>
                <Td>
                  <div className="flex flex-col items-start gap-1">
                    <Button variant="ghost" onClick={() => setId(d.id)}>
                      <span dir="auto">{d.title}</span>
                    </Button>
                    {d.tags.length > 0 && (
                      // px-6 is the default button's own inline padding, so the tags line up with the title.
                      <span dir="auto" className="px-6 text-small text-secondary">
                        {d.tags.join(" · ")}
                      </span>
                    )}
                  </div>
                </Td>
                <Td>
                  <div className="flex flex-col items-start gap-1">
                    <Badge tone={d.status === "failed" ? "error" : d.status === "ready" ? "success" : undefined}>
                      {displayStatus(d.status, t)}
                    </Badge>
                    {d.error ? (
                      <span dir="auto" className="whitespace-normal text-small text-secondary">
                        {localiseProblem({ ...d.error, fix: "" }, locale).title}
                        {fixFor(d.error.code, locale) ? `. ${fixFor(d.error.code, locale)}` : ""}
                      </span>
                    ) : null}
                  </div>
                </Td>
                <Td>
                  <AccessBadge groups={d.accessGroups} />
                </Td>
                <Td>{d.language ?? "—"}</Td>
                <Td>{formatNumber(d.tokenCount)}</Td>
                <Td>
                  {d.quality === null ? "—" : formatNumber(Math.round(d.quality * 100) / 100, { style: "percent" })}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      <More
        next={documents.hasNextPage}
        busy={documents.isFetchingNextPage}
        load={() => void documents.fetchNextPage()}
      />
      {id && <DocumentDetail key={id} path={`${path}/documents/${id}`} close={() => setId(undefined)} />}
    </>
  );
}
