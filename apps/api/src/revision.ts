import { AppError } from "@wakeel/contracts";
import type { FastifyRequest } from "fastify";

/** A numeric document revision as an ETag. */
export const etag = (rev: number) => `"${rev}"`;

/**
 * The revision the client edited, from `If-Match` (architecture §3: mutable documents use ETag and
 * If-Match). A missing or malformed header is a validation failure that says what to send.
 */
export function expectedRevision(request: FastifyRequest): number {
  const header = request.headers["if-match"];
  const match = typeof header === "string" ? /^(?:W\/)?"?(\d{1,9})"?$/.exec(header.trim()) : null;
  if (!match) {
    throw new AppError(
      "validation_failed",
      {},
      { errors: [{ path: "If-Match", code: "required", message: "Send the revision you edited as If-Match" }] },
    );
  }
  return Number(match[1]);
}
