import { z } from "zod";
import { ColumnId, Expression, Identifier, Json, RowId, TableId } from "./common";

export const ColumnType = z.enum(["string", "number", "boolean", "date", "enum", "json"]);
export type ColumnType = z.infer<typeof ColumnType>;

export const Column = z.object({
  id: ColumnId,
  name: Identifier,
  type: ColumnType,
  enumValues: z.array(z.string().min(1)).max(100).optional(),
  required: z.boolean().default(false),
  unique: z.boolean().default(false),
  /** Included in full-text search over the table. */
  searchable: z.boolean().default(false),
  description: z.string().max(300).optional(),
});
export type Column = z.infer<typeof Column>;

export const TableSchema = z.object({
  id: TableId,
  name: Identifier,
  description: z.string().max(500).optional(),
  columns: z.array(Column).min(1).max(50),
});
export type TableSchema = z.infer<typeof TableSchema>;

/** Bot-scoped Studio table schema resource (ADR-047). */
export const NewTableRequest = TableSchema.omit({ id: true }).strict();
export const PatchTableRequest = NewTableRequest.partial();
export const TableSchemaResponse = TableSchema.extend({ revision: z.string() });
export const ListTableSchemasResponse = z.object({
  data: z.array(TableSchemaResponse),
  nextCursor: TableId.nullable(),
});

/**
 * Filter AST. Compiled to parameterised SQL; never interpolated.
 * `V` is the value type: `Json` at the API and in code, `Expression` inside card definitions.
 */
const ops = <V extends z.ZodType>(value: V) =>
  z
    .strictObject({
      eq: value,
      ne: value,
      gt: value,
      gte: value,
      lt: value,
      lte: value,
      in: z.array(value).max(200),
      contains: value,
      startsWith: value,
      isNull: z.boolean(),
    })
    .partial()
    .refine((o) => Object.keys(o).length === 1, "Use exactly one operator per column condition");

export type Filter<V = Json> =
  | { and: Filter<V>[] }
  | { or: Filter<V>[] }
  | { not: Filter<V> }
  | {
      [column: string]: Partial<Record<"eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "contains" | "startsWith", V>> & {
        in?: V[];
        isNull?: boolean;
      };
    };

const COMBINATORS = new Set(["and", "or", "not"]);

/**
 * The shorthand models write for a column condition (ADR-074): a bare value is equality, an array is
 * membership and `null` is "is null". `{ code: "861" }` reads as `{ code: { eq: "861" } }`. An object is
 * left as written, so operator objects and their errors are unchanged.
 */
export function conditionShorthand(raw: unknown): unknown {
  if (raw === null) return { isNull: true };
  if (Array.isArray(raw)) return { in: raw };
  if (typeof raw !== "object") return { eq: raw };
  return raw;
}

export const makeFilter = <V extends z.ZodType>(value: V): z.ZodType<Filter<z.infer<V>>> => {
  const self: z.ZodType<Filter<z.infer<V>>> = z.lazy(() =>
    z.union([
      z.strictObject({ and: z.array(self).min(1).max(20) }),
      z.strictObject({ or: z.array(self).min(1).max(20) }),
      z.strictObject({ not: self }),
      // `and`, `or` and `not` are the combinators above, never columns, so their shapes are not read as shorthand.
      z.record(
        Identifier.refine((name) => !COMBINATORS.has(name)),
        z.preprocess(conditionShorthand, ops(value)),
      ),
    ]),
  ) as z.ZodType<Filter<z.infer<V>>>;
  return self;
};

/** Filter with literal values (APIs, code, tools). */
export const RowFilter = makeFilter(Json);
/** Filter whose values are expressions (card definitions). */
export const RowFilterTemplate = makeFilter(Expression);

export const Sort = z.object({ column: Identifier, direction: z.enum(["asc", "desc"]).default("asc") });

export const TableOperation = z.enum(["find", "get", "insert", "update", "upsert", "delete"]);
export type TableOperation = z.infer<typeof TableOperation>;

export const FindRowsRequest = z.object({
  where: RowFilter.optional(),
  /** Full-text query over searchable columns; combined with `where` by AND. */
  search: z.string().max(500).optional(),
  sort: z.array(Sort).max(3).default([]),
  limit: z.number().int().min(1).max(500).default(50),
  cursor: z.string().optional(),
});
export type FindRowsRequest = z.infer<typeof FindRowsRequest>;

export const TABLE_LIMITS = { columns: 50, rowBytes: 16_384, insertBatch: 500, findLimit: 500 } as const;

/** Table rows use stable column IDs as keys. Filters and upsert names use the schema's current names. */
export const TableRowValues = z.record(ColumnId, Json);
export const TableRowResponse = z.object({ id: RowId, data: TableRowValues, revision: z.string() });
export const TableRowsPage = z.object({
  data: z.array(TableRowResponse),
  nextCursor: z.string().nullable(),
  rowCount: z.number().int().nonnegative(),
});
export const InsertTableRowsRequest = z.strictObject({
  rows: z.array(TableRowValues).min(1).max(TABLE_LIMITS.insertBatch),
});
export const PatchTableRowRequest = z.strictObject({ values: TableRowValues });
export const UpsertTableRowRequest = PatchTableRowRequest.extend({ on: Identifier });
export const ImportTableRowsRequest = z.strictObject({ csv: z.string().min(1).max(1_000_000) });

/** A trusted caller binds the target before the worker executes a table operation (ADR-048). */
export const TableRuntimeCall = z.object({
  target: z.union([z.strictObject({ id: TableId }), z.strictObject({ name: Identifier })]),
  operation: TableOperation,
  surface: z.enum(["card", "code", "tool"]),
  input: Json,
  idempotencyKey: z.string().min(1).max(200),
});
export type TableRuntimeCall = z.infer<typeof TableRuntimeCall>;
