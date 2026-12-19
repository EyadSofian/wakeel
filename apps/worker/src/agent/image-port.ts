import { randomUUID } from "node:crypto";
import type { AgentPorts } from "@wakeel/agents";
import { AppError } from "@wakeel/contracts";
import { type Database, imagesThisMonth, type ObjectStore } from "@wakeel/db";
import type { LlmClient } from "@wakeel/llm";
import type { AgentTurnContext } from "./ports";

/** ADR-120 §2: at most this many images in one reply. */
export const IMAGES_PER_TURN = 2;
/** The default monthly cap per workspace until plans set their own (ADR-120, question 1). */
export const IMAGES_PER_MONTH = 100;
/** S3 presigned links last at most 7 days; channels fetch the image well within that. */
const LINK_SECONDS = 7 * 24 * 3600;

export interface ImagePortDeps {
  db: Database;
  llm: Pick<LlmClient, "generateImage">;
  store: Pick<ObjectStore, "put" | "presignGet">;
  monthlyLimit?: number;
  now(): Date;
}

/** Makes an image on the platform key, stores it under the workspace and returns a link for the reply. */
export function imagePort(deps: ImagePortDeps, turn: AgentTurnContext): NonNullable<AgentPorts["image"]> {
  let made = 0;
  return {
    async generate({ tool, prompt, signal }) {
      if (made >= IMAGES_PER_TURN) throw new AppError("image_turn_limit");
      const used = await deps.db.withWorkspace(turn.workspaceId, (tx) => imagesThisMonth(tx, deps.now()));
      if (used >= (deps.monthlyLimit ?? IMAGES_PER_MONTH)) throw new AppError("image_budget_exceeded");
      made++;
      const out = await deps.llm.generateImage({
        provider: tool.provider,
        prompt,
        size: tool.size,
        purpose: "agent.image",
        context: {
          workspaceId: turn.workspaceId,
          mode: turn.mode,
          botId: turn.botId,
          conversationId: turn.conversationId,
          turnId: turn.turnId,
        },
        signal,
      });
      const ext = out.mediaType === "image/jpeg" ? "jpg" : out.mediaType === "image/webp" ? "webp" : "png";
      const key = `workspaces/${turn.workspaceId}/images/${turn.botId}/${randomUUID()}.${ext}`;
      await deps.store.put(key, out.image, out.mediaType, { signal });
      return { url: await deps.store.presignGet(key, { ttlSeconds: LINK_SECONDS }) };
    },
  };
}
