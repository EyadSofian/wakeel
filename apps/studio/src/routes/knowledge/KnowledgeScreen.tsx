import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  type KbSettings,
  type KbSourceConfig,
  KnowledgeChunk,
  KnowledgeDocumentDetail,
  KnowledgeDocumentSummary,
  KnowledgeSourceSummary,
  type KnowledgeSummary,
  TestKnowledgeResult,
} from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Table,
  Td,
  Textarea,
  THead,
  Th,
  Tr,
  tabClasses,
} from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { useAgentCrumbs } from "../../agents/Breadcrumb";
import { api } from "../../api/client";
import {
  downloadFile,
  knowledgePath,
  useKnowledgeBase,
  useKnowledgeBases,
  useKnowledgePage,
} from "../../api/knowledge";
import { useModels } from "../../api/models";
import { localiseProblem, type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ModelPicker } from "../settings/models/ModelPicker";
import { AddKnowledge } from "./AddKnowledge";
import { AccessBadge, DocumentAccess } from "./DocumentAccess";
import { IngestActivity } from "./IngestActivity";
import { activity, pollEvery } from "./ingest";
import { fixFor, SourceCard } from "./SourceCard";

const home = "/w/$workspaceId/b/$botId/knowledge" as const;
const detail = "/w/$workspaceId/b/$botId/knowledge/$kbId" as const;
const tabs = [
  { id: "sources", labelKey: "knowledge.tab.sources" },
  { id: "documents", labelKey: "knowledge.tab.documents" },
  { id: "search", labelKey: "knowledge.tab.search" },
  { id: "settings", labelKey: "knowledge.tab.settings" },
] as const satisfies readonly { id: string; labelKey: MessageKey }[];
type Tab = (typeof tabs)[number]["id"];

const DOCUMENT_STATUS: Record<string, MessageKey> = {
  pending: "knowledge.documents.status.pending",
  parsing: "knowledge.documents.status.parsing",
  indexing: "knowledge.documents.status.indexing",
  ready: "knowledge.documents.status.ready",
  failed: "knowledge.documents.status.failed",
};

const TRACE_STAGES = [
  { stage: "dense", labelKey: "knowledge.trace.dense" },
  { stage: "lexical", labelKey: "knowledge.trace.lexical" },
  { stage: "fused", labelKey: "knowledge.trace.fused" },
  { stage: "reranked", labelKey: "knowledge.trace.reranked" },
] as const satisfies readonly { stage: string; labelKey: MessageKey }[];

function useKnowledgeWrite<T>(action: (input: T) => Promise<unknown>, onSuccess?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["knowledge"] });
      onSuccess?.();
    },
  });
}
function Pending() {
  const t = useT();
  return (
    <div role="status" aria-label={t("knowledge.loading")}>
      <Skeleton className="h-control-lg w-full" />
    </div>
  );
}
function More({ next, busy, load }: { next: boolean; busy: boolean; load: () => void }) {
  const t = useT();
  return next ? (
    <Button type="button" disabled={busy} onClick={load}>
      {t("knowledge.loadMore")}
    </Button>
  ) : null;
}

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
                          className="text-accent"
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

function NewBase({ workspaceId, botId, close }: { workspaceId: string; botId: string; close: () => void }) {
  const t = useT();
  const models = useModels(workspaceId);
  const [name, setName] = useState("");
  const [model, setModel] = useState<string | null>(null);
  const create = useKnowledgeWrite(async () => {
    const selected = models.data?.find((m) => m.id === model && m.kind === "embedding");
    if (!selected) return;
    return api("POST", knowledgePath(workspaceId, botId), {
      name,
      embeddingModel: `${selected.provider}:${selected.id}`,
    });
  }, close);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t("knowledge.newBase")}
      footer={
        <>
          <Button onClick={close}>{t("knowledge.cancel")}</Button>
          <Button
            type="submit"
            form="new-knowledge"
            variant="primary"
            disabled={create.isPending || !model || !name.trim()}
          >
            {t("knowledge.create")}
          </Button>
        </>
      }
    >
      <form
        id="new-knowledge"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(undefined);
        }}
      >
        {models.isError && <ProblemBanner error={models.error} />}
        {create.isError && <ProblemBanner error={create.error} />}
        <Field label={t("knowledge.field.name")}>
          {(props) => (
            <Input
              {...props}
              dir="auto"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
            />
          )}
        </Field>
        <Field label={t("knowledge.field.embeddingModel")}>
          {(props) => (
            <ModelPicker
              {...props}
              kind="embedding"
              models={models.data ?? []}
              value={model}
              onValueChange={setModel}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function KnowledgeDetail({ workspaceId, botId, base }: { workspaceId: string; botId: string; base: KnowledgeSummary }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("sources");
  const path = `${knowledgePath(workspaceId, botId)}/${base.id}`;
  return (
    <>
      <Link to={home} params={{ workspaceId, botId }} className="text-accent">
        {t("knowledge.allBases")}
      </Link>
      <PageHeader title={<span dir="auto">{base.name}</span>} />
      <nav className="flex flex-wrap gap-5 border-b border-hairline" aria-label={t("knowledge.sections")}>
        {tabs.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-current={tab === item.id ? "page" : undefined}
            className={tabClasses(tab === item.id)}
            onClick={() => setTab(item.id)}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </nav>
      {tab === "sources" && <Sources path={path} workspaceId={workspaceId} botId={botId} />}
      {tab === "documents" && <Documents path={path} />}
      {tab === "search" && <Search path={path} />}
      {tab === "settings" && (
        <Settings key={base.revision} path={path} workspaceId={workspaceId} botId={botId} base={base} />
      )}
    </>
  );
}

/** Known statuses read from the catalogue; anything newer shows as the API wrote it. */
function displayStatus(status: string, t: ReturnType<typeof useT>) {
  const key = DOCUMENT_STATUS[status];
  return key ? t(key) : status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ");
}

function Sources({ path, workspaceId, botId }: { path: string; workspaceId: string; botId: string }) {
  const t = useT();
  const sources = useKnowledgePage(
    `${path}/sources`,
    (raw) => KnowledgeSourceSummary.parse(raw),
    true,
    (rows) => pollEvery(activity(rows)),
  );
  const rows = sources.data?.pages.flatMap((p) => p.data) ?? [];
  const [adding, setAdding] = useState(false);
  const [remove, setRemove] = useState<KnowledgeSourceSummary>();
  const sync = useKnowledgeWrite((id: string) => api("POST", `${path}/sources/${id}/sync`));
  const download = useMutation({ mutationFn: (fileId: string) => downloadFile(workspaceId, fileId) });
  const del = useKnowledgeWrite(
    (s: KnowledgeSourceSummary) => api("DELETE", `${path}/sources/${s.id}`, undefined, { "if-match": s.revision }),
    () => setRemove(undefined),
  );
  return (
    <>
      <AddKnowledge
        workspaceId={workspaceId}
        botId={botId}
        sourcesPath={`${path}/sources`}
        compact={rows.length > 0}
        onMore={() => setAdding(true)}
      />
      {sync.isError && <ProblemBanner error={sync.error} />}
      {download.isError && <ProblemBanner error={download.error} />}
      {sources.isError ? (
        <ProblemBanner error={sources.error} />
      ) : sources.isPending ? (
        <Pending />
      ) : !rows.length ? (
        <p className="text-body text-secondary">{t("knowledge.sources.empty")}</p>
      ) : (
        <section aria-label={t("knowledge.sources.label")} className="wk-activity-clearance flex flex-col gap-4">
          {rows.map((s) => (
            <SourceCard
              key={s.id}
              source={s}
              syncing={sync.isPending && sync.variables === s.id}
              onSync={() => sync.mutate(s.id)}
              onRemove={() => setRemove(s)}
              {...(s.fileId ? { onDownload: () => s.fileId && download.mutate(s.fileId) } : {})}
            />
          ))}
        </section>
      )}
      <More next={sources.hasNextPage} busy={sources.isFetchingNextPage} load={() => void sources.fetchNextPage()} />
      <IngestActivity activity={sources.data ? activity(rows) : undefined} />
      {adding && <NewSource path={path} close={() => setAdding(false)} />}
      {remove && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setRemove(undefined);
          }}
          title={t("knowledge.remove.title")}
          description={t("knowledge.remove.body")}
          footer={
            <>
              <Button onClick={() => setRemove(undefined)}>{t("knowledge.cancel")}</Button>
              <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate(remove)}>
                {t("knowledge.remove.confirm")}
              </Button>
            </>
          }
        >
          {del.isError && <ProblemBanner error={del.error} />}
          <p dir="auto">{remove.label}</p>
        </Dialog>
      )}
    </>
  );
}

function NewSource({ path, close }: { path: string; close: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<Exclude<KbSourceConfig["kind"], "file">>("text");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const create = useKnowledgeWrite(async () => {
    let source: unknown;
    if (kind === "text") source = { kind, title, text: content };
    else source = { kind, url: content.trim() };
    return api("POST", `${path}/sources`, { source });
  }, close);
  const valid = kind === "text" ? Boolean(title.trim() && content.trim()) : Boolean(content.trim());
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !create.isPending) close();
      }}
      title={t("knowledge.newSource.title")}
      footer={
        <>
          <Button disabled={create.isPending} onClick={close}>
            {t("knowledge.cancel")}
          </Button>
          <Button type="submit" form="new-source" variant="primary" disabled={!valid || create.isPending}>
            {t("knowledge.newSource.add")}
          </Button>
        </>
      }
    >
      <form
        id="new-source"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(undefined);
        }}
      >
        {create.isError && <ProblemBanner error={create.error} />}
        <Field label={t("knowledge.newSource.type")}>
          {(p) => (
            <Select
              {...p}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Exclude<KbSourceConfig["kind"], "file">);
                setContent("");
              }}
            >
              <option value="text">{t("knowledge.newSource.text")}</option>
              <option value="url">{t("knowledge.newSource.url")}</option>
              <option value="sitemap">{t("knowledge.newSource.sitemap")}</option>
              <option value="crawl">{t("knowledge.newSource.crawl")}</option>
            </Select>
          )}
        </Field>
        {kind === "text" ? (
          <>
            <Field label={t("knowledge.newSource.titleField")}>
              {(p) => (
                <Input
                  {...p}
                  dir="auto"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={200}
                />
              )}
            </Field>
            <Field label={t("knowledge.newSource.textField")}>
              {(p) => (
                <Textarea
                  {...p}
                  dir="auto"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                  maxLength={200_000}
                />
              )}
            </Field>
          </>
        ) : (
          <Field label={t("knowledge.newSource.address")}>
            {(p) => (
              <Input
                {...p}
                type="url"
                dir="ltr"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
              />
            )}
          </Field>
        )}
      </form>
    </Dialog>
  );
}

function Documents({ path }: { path: string }) {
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
function DocumentDetail({ path, close }: { path: string; close: () => void }) {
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
function Search({ path }: { path: string }) {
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

function Settings({
  path,
  workspaceId,
  botId,
  base,
}: {
  path: string;
  workspaceId: string;
  botId: string;
  base: KnowledgeSummary;
}) {
  const t = useT();
  const nav = useNavigate();
  const [name, setName] = useState(base.name);
  const [description, setDescription] = useState(base.description);
  const [floor, setFloor] = useState(base.settings.minScore?.toString() ?? "");
  const [ocr, setOcr] = useState(base.settings.ocrModel ?? "");
  const [pages, setPages] = useState(base.settings.maxOcrPages?.toString() ?? "");
  const [confirm, setConfirm] = useState(false);
  const save = useKnowledgeWrite(async () => {
    const settings: KbSettings = {
      ...(floor ? { minScore: Number(floor) } : {}),
      ...(ocr.trim() ? { ocrModel: ocr.trim() } : {}),
      ...(pages ? { maxOcrPages: Number(pages) } : {}),
    };
    return api("PATCH", path, { name, description, settings }, { "if-match": base.revision });
  });
  const del = useKnowledgeWrite(
    () => api("DELETE", path, undefined, { "if-match": base.revision }),
    () => {
      void nav({ to: home, params: { workspaceId, botId } });
    },
  );
  return (
    <>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {save.isError && <ProblemBanner error={save.error} />}
        <Field label={t("knowledge.settings.name")}>
          {(p) => (
            <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
          )}
        </Field>
        <Field label={t("knowledge.settings.description")}>
          {(p) => (
            <Textarea
              {...p}
              dir="auto"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
            />
          )}
        </Field>
        <Field label={t("knowledge.settings.embeddingModel")}>
          {(p) => <Input {...p} value={base.embeddingModel} readOnly />}
        </Field>
        <Field label={t("knowledge.settings.minScore")}>
          {(p) => <Input {...p} type="number" step="any" value={floor} onChange={(e) => setFloor(e.target.value)} />}
        </Field>
        <Field label={t("knowledge.settings.ocrModel")}>
          {(p) => <Input {...p} value={ocr} onChange={(e) => setOcr(e.target.value)} />}
        </Field>
        <Field label={t("knowledge.settings.maxOcrPages")}>
          {(p) => (
            <Input {...p} type="number" min={1} max={500} value={pages} onChange={(e) => setPages(e.target.value)} />
          )}
        </Field>
        <div>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {t("knowledge.settings.save")}
          </Button>
        </div>
      </form>
      <div>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          {t("knowledge.delete")}
        </Button>
      </div>
      {confirm && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) setConfirm(false);
          }}
          title={t("knowledge.delete.title")}
          description={t("knowledge.delete.body")}
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>{t("knowledge.cancel")}</Button>
              <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate(undefined)}>
                {t("knowledge.delete.confirm")}
              </Button>
            </>
          }
        >
          {del.isError && <ProblemBanner error={del.error} />}
        </Dialog>
      )}
    </>
  );
}
