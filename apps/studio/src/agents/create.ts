import {
  CreateFileResponse,
  FIRST_WEBSITE_CRAWL,
  type KnowledgeSourceSummary,
  type ModelSummary,
} from "@wakeel/contracts/browser";
import { ApiError, api, networkProblem } from "@wakeel/web/api";
import { knowledgePath } from "../api/knowledge";
import { isSettled, sourcePhase } from "../routes/knowledge/ingest";
import { agentPaths, askArchitect } from "./api";

/**
 * "Vibe your agent" (ADR-079 §3, ADR-081 §2): create the agent, read the company's website and
 * files into one knowledge base, wait until they are indexed (reporting pages and files as they
 * land), then let the Architect write the agent from what it learned. Each step reports itself, so
 * the build screen shows real progress and which step failed, with the agent already openable.
 */

export type CreateStep = "agent" | "website" | "files" | "learning" | "draft";

export interface CreateProgress {
  step: CreateStep;
  /** Files uploaded so far, during `files`. */
  uploaded?: number;
  /** While `learning`: pages the crawl found and pages indexed, files indexed. */
  knowledge?: KnowledgeProgress;
}

export interface CreateInput {
  workspaceId: string;
  description: string;
  name?: string;
  /** The company's website; every page on it is read (a crawl through egress, ADR-081). */
  website?: string;
  files: File[];
  models: ModelSummary[];
  /** The new knowledge base's name, in the builder's language; "Company knowledge" when absent. */
  knowledgeName?: string;
  onProgress(p: CreateProgress): void;
  /**
   * The person chose "Write the agent now" while the knowledge is still being read. Checked before
   * each wait; reading carries on in the background and the agent can search what is read.
   */
  proceed?: () => boolean;
  /** Clock and sleep for waiting on indexing; real ones by default, fakes in tests. */
  wait?: { sleep(ms: number): Promise<void>; now(): number; timeoutMs?: number; everyMs?: number };
}

/**
 * How long the build waits for the knowledge before writing the agent anyway. Long enough for a
 * 150-page site with documents; it only guards against a source that never finishes. Until p26-2 it
 * was four minutes, which wrote agents from three files while their website was still being read.
 */
export const KNOWLEDGE_WAIT_MS = 20 * 60_000;

/** The ingestion stages in pipeline order, for the build's live counts. */
export const STAGE_ORDER = ["fetch", "parse", "normalise", "chunk", "embed", "index"] as const;

/** What a new agent does when the person wrote nothing: answer about the company, hand over when asked. */
export const DEFAULT_PURPOSE =
  "Answer customers' questions about the company from its website and documents, in the customer's language and dialect, help them choose, and pass the chat to a person when they ask for one.";

/** "engosoft.com" → "https://engosoft.com"; anything without a dot is not a website. */
export function normaliseWebsite(raw: string): string | undefined {
  const t = raw.trim();
  if (!t) return undefined;
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return u.hostname.includes(".") ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export interface KnowledgeProgress {
  pagesFound: number;
  pagesRead: number;
  files: number;
  filesRead: number;
  /** Every source has finished, well or not. */
  settled: boolean;
  /** Labels of sources that failed (a site that blocks robots, a file with no text). */
  failed: string[];
  /** A website source is still walking the site, so more pages may be found. */
  crawling: boolean;
  /** Each stage's counts summed across sources, in pipeline order; stages nothing reached are left out. */
  stages: { stage: string; done: number; running: number; failed: number }[];
}

/** Sums the sources' counters into what the build screen shows. */
export function knowledgeProgress(sources: readonly KnowledgeSourceSummary[]): KnowledgeProgress {
  const web = sources.filter((s) => s.kind === "crawl" || s.kind === "sitemap" || s.kind === "url");
  const files = sources.filter((s) => s.kind === "file");
  return {
    pagesFound: web.reduce((n, s) => n + s.documents, 0),
    pagesRead: web.reduce((n, s) => n + s.ready, 0),
    files: files.length,
    filesRead: files.filter((s) => sourcePhase(s) === "ready" || sourcePhase(s) === "partial").length,
    // A source turns "ready" when its pages are queued, not read: the documents decide (ingest.ts).
    settled: sources.length > 0 && sources.every((s) => isSettled(sourcePhase(s))),
    failed: sources.filter((s) => sourcePhase(s) === "failed").map((s) => s.label),
    crawling: web.some((s) => s.status === "syncing"),
    stages: sumStages(sources),
  };
}

function sumStages(sources: readonly KnowledgeSourceSummary[]): KnowledgeProgress["stages"] {
  const sums = new Map<string, { stage: string; done: number; running: number; failed: number }>();
  for (const s of sources)
    for (const st of s.stages) {
      const t = sums.get(st.stage) ?? { stage: st.stage, done: 0, running: 0, failed: 0 };
      t.done += st.done;
      t.running += st.running;
      t.failed += st.failed;
      sums.set(st.stage, t);
    }
  const rank = (stage: string) => {
    const i = (STAGE_ORDER as readonly string[]).indexOf(stage);
    return i === -1 ? STAGE_ORDER.length : i;
  };
  return [...sums.values()].sort((a, b) => rank(a.stage) - rank(b.stage));
}

/** The embedding model new knowledge bases use: one the platform (or the workspace) can serve. */
export function embeddingModelFor(models: readonly ModelSummary[]): string | undefined {
  const usable = models.filter((m) => m.kind === "embedding" && m.available);
  const pick = usable.find((m) => m.id === "text-embedding-3-large") ?? usable[0];
  return pick ? `${pick.provider}:${pick.id}` : undefined;
}

/**
 * Models Create needs that cannot be served right now (ADR-088). The platform provides every model,
 * so this is an operator problem, never a key the builder must add; Create waits rather than leave a
 * half-made agent behind.
 */
export interface UnavailableModels {
  /** The agent's model, when it cannot be served. */
  chat?: string;
  /** True when there are sources to read and no embedding model can be served. */
  embedding: boolean;
}

export function unavailableModels(
  models: readonly ModelSummary[],
  agentModel: string,
  withSources: boolean,
): UnavailableModels {
  const chat = models.find((m) => m.id === agentModel);
  return {
    ...(chat && !chat.available ? { chat: chat.id } : {}),
    embedding: withSources && embeddingModelFor(models) === undefined,
  };
}

export const hasUnavailableModels = (m: UnavailableModels): boolean => m.chat !== undefined || m.embedding;

/**
 * No embedding model can be served, so the sources cannot be read. Its own class so the screen can
 * say so in the builder's language; the problem underneath is unchanged.
 */
export class NoEmbeddingModel extends ApiError {
  constructor() {
    super({
      ...networkProblem(),
      title: "There is no embedding model with a key",
      fix: "Add an OpenAI key in Models, then add your website and files in Knowledge.",
    });
  }
}

export class CreateFailed extends Error {
  constructor(
    readonly botId: string | undefined,
    readonly step: CreateStep,
    override readonly cause: unknown,
  ) {
    super(cause instanceof ApiError ? cause.problem.title : "The agent could not be created");
  }
}

/** Announces, uploads and completes one knowledge file; returns its id. */
export async function uploadKnowledgeFile(workspaceId: string, botId: string, file: File): Promise<string> {
  const files = `/v1/workspaces/${workspaceId}/files`;
  const { file: record, upload: target } = CreateFileResponse.parse(
    await api("POST", files, {
      botId,
      purpose: "kb_source",
      name: file.name,
      mime: file.type || "application/octet-stream",
      size: file.size,
    }),
  );
  const put = await fetch(target.url, {
    method: target.method,
    headers: target.headers,
    body: file,
    credentials: "omit",
    redirect: "error",
  }).catch(() => undefined);
  if (!put?.ok) throw new ApiError(networkProblem());
  await api("POST", `${files}/${record.id}/complete`);
  return record.id;
}

export async function createAgentFrom(
  input: CreateInput,
): Promise<{ botId: string; notes: string; knowledge?: KnowledgeProgress; early: boolean }> {
  const { workspaceId: ws } = input;
  const description = input.description.trim() || DEFAULT_PURPOSE;
  let botId: string | undefined;
  let step: CreateStep = "agent";
  let learned: KnowledgeProgress | undefined;
  let early = false;
  try {
    input.onProgress({ step });
    const created = await api<{ botId: string; rev: number }>("POST", agentPaths.list(ws), {
      ...(input.name?.trim() ? { name: input.name.trim() } : {}),
      description,
    });
    botId = created.botId;
    let rev = created.rev;

    const website = input.website ? normaliseWebsite(input.website) : undefined;
    if (website || input.files.length > 0) {
      const embeddingModel = embeddingModelFor(input.models);
      if (!embeddingModel) throw new NoEmbeddingModel();
      step = website ? "website" : "files";
      input.onProgress({ step });
      const kb = await api<{ id: string }>("POST", knowledgePath(ws, botId), {
        name: input.knowledgeName?.trim() || "Company knowledge",
        embeddingModel,
      });
      const sources = `${knowledgePath(ws, botId)}/${kb.id}/sources`;
      if (website) {
        await api("POST", sources, {
          source: { kind: "crawl", url: website, ...FIRST_WEBSITE_CRAWL },
        });
      }
      if (input.files.length > 0) {
        step = "files";
        input.onProgress({ step, uploaded: 0 });
        let uploaded = 0;
        for (const file of input.files) {
          const fileId = await uploadKnowledgeFile(ws, botId, file);
          await api("POST", sources, { source: { kind: "file", fileId } });
          uploaded += 1;
          input.onProgress({ step, uploaded });
        }
      }

      // Read everything before the agent is written, so it is written for this company (ADR-081 §3).
      step = "learning";
      const wait = input.wait ?? {
        sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
        now: () => Date.now(),
      };
      const deadline = wait.now() + (wait.timeoutMs ?? KNOWLEDGE_WAIT_MS);
      for (;;) {
        const page = await api<{ data: KnowledgeSourceSummary[] }>("GET", `${sources}?limit=100`);
        learned = knowledgeProgress(page.data);
        input.onProgress({ step, knowledge: learned });
        if (learned.settled) break;
        // Writing before everything is read is the person's choice, or the guard against a source
        // that never ends; either way the result says so, so the screen can tell them.
        if (input.proceed?.() || wait.now() >= deadline) {
          early = true;
          break;
        }
        await wait.sleep(wait.everyMs ?? 1500);
      }
    }

    step = "draft";
    input.onProgress({ step, ...(learned ? { knowledge: learned } : {}) });
    const drafted = await askArchitect(ws, botId, rev, description, "new");
    rev = drafted.rev;
    return { botId, notes: drafted.notes, early, ...(learned ? { knowledge: learned } : {}) };
  } catch (cause) {
    throw new CreateFailed(botId, step, cause);
  }
}

const ORDER: CreateStep[] = ["agent", "website", "files", "learning", "draft"];

type StepState = "waiting" | "working" | "done";

/**
 * Where each step really is. Reading the website and the files goes on while the next steps start
 * (indexing runs in the background), so a step is done only when its own counters say so, not
 * when the pipeline has moved past it.
 */
export function stepState(step: CreateStep, progress: CreateProgress, k: KnowledgeProgress | undefined): StepState {
  const at = ORDER.indexOf(progress.step);
  const mine = ORDER.indexOf(step);
  if (mine > at) return "waiting";
  const reading = progress.step === "website" || progress.step === "files" || progress.step === "learning";
  if (step === "website") return reading && !(k?.settled ?? false) ? "working" : "done";
  if (step === "files") {
    if (progress.step === "files") return "working";
    return reading && k !== undefined && !k.settled && k.filesRead < k.files ? "working" : "done";
  }
  return mine === at ? "working" : "done";
}
