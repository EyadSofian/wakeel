import { type SQL, sql } from "drizzle-orm";

/**
 * A `LIKE` pattern that matches `term` as plain text, anywhere in the value.
 *
 * `%`, `_` and `\` have meaning inside a LIKE pattern, so a term typed into a search box has them
 * escaped first: without it, searching `_` matched every row, and a trailing `\` made the pattern
 * invalid. `\` is Postgres's default escape character, so the pattern needs no `ESCAPE` clause and
 * the planner still sees the plain operator a trigram index serves (ADR-103 §6).
 */
export const likeContains = (term: string): string => `%${term.replace(/[\\%_]/g, "\\$&")}%`;

/** `alias.column ilike <pattern>`, with the term escaped. */
export const ilikeContains = (column: SQL, term: string): SQL => sql`${column} ilike ${likeContains(term)}`;
