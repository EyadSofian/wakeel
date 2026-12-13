// One document: its access, its parsed text and its chunks.
import { useQuery } from "@tanstack/react-query";
import { KnowledgeChunk, KnowledgeDocumentDetail } from "@wakeel/contracts/browser";
import { Button } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useKnowledgePage } from "../../../api/knowledge";
import { useLocale } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { DocumentAccess } from "../DocumentAccess";
import { More, Pending } from "./shared";

export function DocumentDetail({ path, close }: { path: string; close: () => void }) {
  const { t, formatNumber } = useLocale();
  const document = useQuery({
    queryKey: ["knowledge", path, "document"],
    queryFn: async () => KnowledgeDocumentDetail.parse(await api("GET", path)),
  });
  const chunks = useKnowledgePage(`${path}/chunks`, (raw) => KnowledgeChunk.parse(raw));
  return (
    <section className="flex flex-col gap-5" aria-label={t("knowledge.document.preview")}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-title" dir="auto">
          {document.data?.title ?? t("knowledge.document.fallbackTitle")}
        </h2>
        <Button onClick={close}>{t("knowledge.document.close")}</Button>
      </div>
      {document.isError && <ProblemBanner error={document.error} />}
      {chunks.isError && <ProblemBanner error={chunks.error} />}
      {document.data && <DocumentAccess key={document.data.revision} path={path} document={document.data} />}
      {document.isPending || chunks.isPending ? (
        <Pending />
      ) : (
        <div className="grid grid-cols-2 gap-5">
          <section className="min-w-0">
            <h3 className="text-title">{t("knowledge.document.parsed")}</h3>
            <p dir="auto" className="whitespace-pre-wrap break-words">
              {document.data?.markdown ?? t("knowledge.document.parsing")}
            </p>
          </section>
          <section className="min-w-0">
            <h3 className="text-title">{t("knowledge.document.chunks")}</h3>
            {chunks.data?.pages
              .flatMap((p) => p.data)
              .map((c) => (
                <article className="border-b border-hairline py-4" key={c.id}>
                  <h4 dir="auto" className="text-small text-secondary">
                    {c.headingPath.join(" / ") || t("knowledge.document.chunk", { n: formatNumber(c.ordinal + 1) })}
                  </h4>
                  {c.context && (
                    <p dir="auto" className="text-small text-secondary">
                      {c.context}
                    </p>
                  )}
                  <p dir="auto" className="whitespace-pre-wrap break-words">
                    {c.text}
                  </p>
                </article>
              ))}
            <More next={chunks.hasNextPage} busy={chunks.isFetchingNextPage} load={() => void chunks.fetchNextPage()} />
          </section>
        </div>
      )}
    </section>
  );
}
