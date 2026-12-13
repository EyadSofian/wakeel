import { AppError, BotId, type ErrorCode, VersionId } from "@wakeel/contracts";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

/**
 * A route's path parameters, parsed with their schema.
 *
 * Fastify types `request.params` as `unknown`; casting it hands a route whatever string was in the
 * URL. Parsed here, an id that is not the right kind of id never reaches a query. A value that does
 * not parse cannot name anything that exists, so the answer is `not_found` (or the resource's own
 * not-found code) rather than a validation error that would describe the URL's shape.
 */
export function pathParams<S extends z.ZodType>(
  schema: S,
  request: FastifyRequest,
  notFound: ErrorCode = "not_found",
): z.infer<S> {
  const parsed = schema.safeParse(request.params);
  if (!parsed.success) throw new AppError(notFound);
  return parsed.data;
}

/** `:botId`, which most Studio bot routes take. */
export const BotParams = z.object({ botId: BotId });
/** `:botId/versions/:versionId`. */
export const BotVersionParams = z.object({ botId: BotId, versionId: VersionId });
