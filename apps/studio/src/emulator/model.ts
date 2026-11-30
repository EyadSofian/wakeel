import type { EmulatorStateResponse } from "@wakeel/contracts";

/** The transcript reducer is shared with the demo chat page (ADR-061); it lives in `@wakeel/ui`. */
export {
  applyEvent,
  describeError,
  emptyTranscript,
  partialPayload,
  requestFailed,
  startTurn,
  type Transcript,
  type TranscriptEntry,
  userMessage,
  userPostback,
} from "@wakeel/ui";

/** Variable ids whose value is new or different since the previous snapshot (the Variables tab). */
export function changedVariables(
  before: EmulatorStateResponse | undefined,
  after: EmulatorStateResponse,
): ReadonlySet<string> {
  if (!before) return new Set();
  const old = new Map(before.variables.map((v) => [v.id, JSON.stringify(v.value)]));
  return new Set(after.variables.filter((v) => old.get(v.id) !== JSON.stringify(v.value)).map((v) => v.id));
}
