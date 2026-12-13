// The Search tab: a test search over the base, and the trace that explains why a passage ranked.
import { useMutation } from "@tanstack/react-query";
import { TestKnowledgeResult } from "@wakeel/contracts/browser";
import { Button, EmptyState, Field, Input, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { type FormEvent, useState } from "react";
import { type MessageKey, useLocale } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { Pending } from "./shared";

const TRACE_STAGES = [
  { stage: "dense", labelKey: "knowledge.trace.dense" },
  { stage: "lexical", labelKey: "knowledge.trace.lexical" },
  { stage: "fused", labelKey: "knowledge.trace.fused" },
  { stage: "reranked", labelKey: "knowledge.trace.reranked" },
] as const satisfies readonly { stage: string; labelKey: MessageKey }[];

export function Search({ path }: { path: string }) {
  const { t, formatNumber } = useLocale();
  const score = (value: number) => formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const [query, setQuery] = useState("");
  const [why, setWhy] = useState<string>();
  const search = useMutation({
    mutationFn: async () => TestKnowledgeResult.parse(await api("POST", `${path}/test-search`, { query })),
  });
  const trace = search.data?.trace;
  const selected = search.data?.passages.find((p) => p.chunkId === why);
  function submit(e: FormEvent) {
    e.preventDefault();
    setWhy(undefined);
    search.mutate();
  }
  return (
    <>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("knowledge.search.query")}>
          {(p) => (
            <Input
              {...p}
              dir="auto"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              required
              maxLength={8000}
            />
          )}
        </Field>
        <div>
          <Button type="submit" variant="primary" disabled={!query.trim() || search.isPending}>
            {t("knowledge.search.submit")}
          </Button>
        </div>
      </form>
      {search.isPending && <Pending />}
      {search.isError && <ProblemBanner error={search.error} />}
      {search.isSuccess &&
        (search.data.passages.length === 0 ? (
          <EmptyState title={t("knowledge.search.empty.title")} detail={t("knowledge.search.empty.detail")} />
        ) : (
          <Table label={t("knowledge.search.results")}>
            <THead>
              <tr>
                <Th>{t("knowledge.search.col.score")}</Th>
                <Th>{t("knowledge.search.col.passage")}</Th>
                <Th>{t("knowledge.search.col.document")}</Th>
                <Th>{t("knowledge.search.col.why")}</Th>
              </tr>
            </THead>
            <tbody>
              {search.data.passages.map((p) => (
                <Tr key={p.chunkId}>
                  <Td>{score(p.score)}</Td>
                  <Td>
                    <p dir="auto" className="whitespace-normal break-words">
                      {p.text}
                    </p>
                  </Td>
                  <Td>
                    <span dir="auto" className="whitespace-normal">
                      {p.title}
                    </span>
                  </Td>
                  <Td>
                    <Button onClick={() => setWhy(p.chunkId)}>{t("knowledge.search.why")}</Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ))}
      {trace && selected && (
        <section className="flex flex-col gap-4" aria-label={t("knowledge.trace.title")}>
          <h2 className="text-title">{t("knowledge.trace.title")}</h2>
          <p dir="auto">{trace.queryNormalised}</p>
          <Table label={t("knowledge.trace.stages")}>
            <THead>
              <tr>
                <Th>{t("knowledge.trace.col.stage")}</Th>
                <Th>{t("knowledge.trace.col.rank")}</Th>
                <Th>{t("knowledge.trace.col.score")}</Th>
              </tr>
            </THead>
            <tbody>
              {TRACE_STAGES.map(({ stage, labelKey }) => {
                const list = trace[stage];
                const index = list.findIndex((x) => x.chunkId === selected.chunkId);
                const found = list[index];
                return (
                  <Tr key={stage}>
                    <Td className="capitalize">{t(labelKey)}</Td>
                    <Td>{index === -1 ? "—" : formatNumber(index + 1)}</Td>
                    <Td>{found ? score(found.score) : "—"}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </section>
      )}
    </>
  );
}
