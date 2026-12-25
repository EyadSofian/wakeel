import type { DatabaseEngine, KbSyncSchedule } from "@wakeel/contracts/browser";
import { readQuery } from "./query-model";

/** A database source while it is filled in (ADR-137 §4). */
export interface DatabaseSourceDraft {
  name: string;
  connectionId: string;
  engine: DatabaseEngine;
  query: string;
  keyColumn: string;
  titleColumn: string;
  maxRows: number;
  schedule: KbSyncSchedule;
}

export const EMPTY_DATABASE_SOURCE: DatabaseSourceDraft = {
  name: "",
  connectionId: "",
  engine: "postgres",
  query: "",
  keyColumn: "",
  titleColumn: "",
  maxRows: 1_000,
  schedule: "1 day",
};

export const databaseSourceReady = (d: DatabaseSourceDraft): boolean =>
  [d.name, d.connectionId, d.keyColumn, d.titleColumn].every((v) => v.trim() !== "") &&
  readQuery(d.query, d.engine, false).ok;

export function databaseSourceBody({ engine: _, schedule, ...d }: DatabaseSourceDraft) {
  return { source: { kind: "database" as const, ...d }, ...(schedule === null ? {} : { schedule }) };
}

/**
 * The columns to start from once the rows are known: a column called id, and one that reads like a
 * name. Only a choice the query no longer returns, or none yet, is replaced.
 */
export function suggestColumns(
  columns: readonly string[],
  draft: Pick<DatabaseSourceDraft, "keyColumn" | "titleColumn">,
) {
  const pick = (names: readonly string[]) => columns.find((c) => names.includes(c.toLowerCase()));
  const keep = (current: string, suggested: string | undefined) =>
    columns.includes(current) ? current : (suggested ?? columns[0] ?? "");
  return {
    keyColumn: keep(draft.keyColumn, pick(["id", "_id", "code", "sku"])),
    titleColumn: keep(draft.titleColumn, pick(["title", "name", "question", "subject"])),
  };
}
