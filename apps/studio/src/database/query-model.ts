import {
  type DatabaseEngine,
  DatabaseParameter,
  DatabaseQueryError,
  type QueryProblem,
  queryValues,
} from "@wakeel/contracts/browser";

/** What the form knows about a query as it is typed (ADR-137 §5), without asking the database. */
export type QueryState =
  | { ok: true; names: string[] }
  | { ok: false; problem: QueryProblem | "name" | "noValues" | "tooMany"; name?: string };

const NAME = DatabaseParameter.shape.name;
const MAX_VALUES = 10;

export function readQuery(query: string, engine: DatabaseEngine, withValues: boolean): QueryState {
  let names: string[];
  try {
    names = queryValues(query, engine);
  } catch (error) {
    if (error instanceof DatabaseQueryError) return { ok: false, problem: error.problem };
    throw error;
  }
  const [first] = names;
  if (!withValues && first !== undefined) return { ok: false, problem: "noValues", name: first };
  const bad = names.find((name) => !NAME.safeParse(name).success);
  if (bad !== undefined) return { ok: false, problem: "name", name: bad };
  if (names.length > MAX_VALUES) return { ok: false, problem: "tooMany" };
  return { ok: true, names };
}

/**
 * The parameters a query needs, in its own order: what was already set up is kept, a new name starts
 * as text from the chat, and one the query no longer uses goes. While the query cannot be read, as
 * when a quote is half typed, nothing is lost.
 */
export function followQuery(state: QueryState, current: readonly DatabaseParameter[]): DatabaseParameter[] {
  if (!state.ok) return [...current];
  return state.names.map(
    (name) => current.find((p) => p.name === name) ?? { name, type: "text" as const, description: "" },
  );
}

export const EXAMPLE_SQL = "select status, delivery_date\nfrom orders\nwhere order_number = :order_number";
export const EXAMPLE_ROWS_SQL = "select id, title, description, price\nfrom products";
export const EXAMPLE_MONGO =
  '{\n  "collection": "orders",\n  "filter": { "order_number": ":order_number" },\n  "projection": { "status": 1 }\n}';
export const EXAMPLE_ROWS_MONGO =
  '{\n  "collection": "products",\n  "projection": { "title": 1, "description": 1, "price": 1 }\n}';

export function exampleQuery(engine: DatabaseEngine, withValues: boolean): string {
  if (engine === "mongodb") return withValues ? EXAMPLE_MONGO : EXAMPLE_ROWS_MONGO;
  return withValues ? EXAMPLE_SQL : EXAMPLE_ROWS_SQL;
}
