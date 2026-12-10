import { CreateFileResponse, type ModelSummary } from "@wakeel/contracts";
import { ApiError, api, networkProblem } from "../api/client";
import { knowledgePath } from "../api/knowledge";
import { agentPaths, askArchitect } from "./api";

/**
 * Creating an agent from a description and files (ADR-079 §3 "Create"), in the order that lets
 * the Architect see the knowledge: create the agent, put the files in a knowledge base (indexing
 * goes on in the background), then draft the agent. Each step reports itself, so the screen shows
 * where it is and which step failed, with the agent already created and openable.
 */

export type CreateStep = "agent" | "upload" | "draft";

export interface CreateProgress {
  step: CreateStep;
  /** Files uploaded so far, during `upload`. */
  uploaded?: number;
}

export interface CreateInput {
  workspaceId: string;
  description: string;
  name?: string;
  files: File[];
  models: ModelSummary[];
  onProgress(p: CreateProgress): void;
}

/** The embedding model new knowledge bases use: one the workspace has a key for. */
export function embeddingModelFor(models: readonly ModelSummary[]): string | undefined {
  const usable = models.filter((m) => m.kind === "embedding" && m.keySet);
  const pick = usable.find((m) => m.id === "text-embedding-3-large") ?? usable[0];
  return pick ? `${pick.provider}:${pick.id}` : undefined;
}

/** What the workspace still needs before Create can finish: a key for the agent's model, and an embedding key when there are files. */
export interface MissingKeys {
  /** The provider of the model new agents use, when the workspace has no key for it. */
  chat?: string;
  /** True when files were given and no embedding model has a key. */
  embedding: boolean;
}

export function missingKeys(models: readonly ModelSummary[], agentModel: string, withFiles: boolean): MissingKeys {
  const chat = models.find((m) => m.id === agentModel);
  return {
    ...(chat && !chat.keySet ? { chat: chat.provider } : {}),
    embedding: withFiles && embeddingModelFor(models) === undefined,
  };
}

export const hasMissingKeys = (m: MissingKeys): boolean => m.chat !== undefined || m.embedding;

export class CreateFailed extends Error {
  constructor(
    readonly botId: string | undefined,
    readonly step: CreateStep,
    override readonly cause: unknown,
  ) {
    super(cause instanceof ApiError ? cause.problem.title : "The agent could not be created");
  }
}

async function upload(workspaceId: string, botId: string, file: File): Promise<string> {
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

export async function createAgentFrom(input: CreateInput): Promise<{ botId: string; notes: string }> {
  const { workspaceId: ws } = input;
  let botId: string | undefined;
  let step: CreateStep = "agent";
  try {
    input.onProgress({ step });
    const created = await api<{ botId: string; rev: number }>("POST", agentPaths.list(ws), {
      ...(input.name?.trim() ? { name: input.name.trim() } : {}),
      description: input.description,
    });
    botId = created.botId;
    let rev = created.rev;

    if (input.files.length > 0) {
      step = "upload";
      input.onProgress({ step, uploaded: 0 });
      const embeddingModel = embeddingModelFor(input.models);
      if (!embeddingModel)
        throw new ApiError({
          ...networkProblem(),
          title: "There is no embedding model with a key",
          fix: "Add an OpenAI key in Settings → Models, then add the files in Knowledge.",
        });
      const kb = await api<{ id: string }>("POST", knowledgePath(ws, botId), { name: "Knowledge", embeddingModel });
      let uploaded = 0;
      for (const file of input.files) {
        const fileId = await upload(ws, botId, file);
        await api("POST", `${knowledgePath(ws, botId)}/${kb.id}/sources`, { source: { kind: "file", fileId } });
        uploaded += 1;
        input.onProgress({ step, uploaded });
      }
    }

    step = "draft";
    input.onProgress({ step });
    const drafted = await askArchitect(ws, botId, rev, input.description, "new");
    rev = drafted.rev;
    return { botId, notes: drafted.notes };
  } catch (cause) {
    throw new CreateFailed(botId, step, cause);
  }
}
