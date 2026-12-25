import { AppError, KbSettings, SearchCandidate, type SearchFilters } from "@wakeel/contracts";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { Tx } from "../client";
import { knowledgeBases } from "../schema/kb";

/** Resolves every requested base, including its bot boundary, before a model receives the query. */
export async function resolveSearchBases(tx: Tx, botId: string, kbIds: readonly string[]) {
  const unique = [...new Set(kbIds)];
  if (!unique.length) throw new AppError("validation_failed");
  const rows = await tx
    .select()
    .from(knowledgeBases)
    .where(and(eq(knowledgeBases.botId, botId), inArray(knowledgeBases.id, unique)));
  if (rows.length !== unique.length) throw new AppError("not_found");
  return rows.map((row) => ({
    id: row.id,
    embeddingModel: row.embeddingModel,
    indexVersion: row.indexVersion,
    ...KbSettings.parse(row.settings),
  }));
}

// The passage names the document version that answered (ADR-087 §5) and carries its page (ADR-093 §2).
const COLUMNS = sql`c.id as "chunkId", c.document_id as "documentId", c.kb_id as "kbId", d.source_id as "sourceId", d.lang as language, d.title, d.uri, c.heading_path as "headingPath", c.text, case when d.current_version is null then c.meta else c.meta || jsonb_build_object('version', d.current_version) end as meta, c.ordinal, d.meta -> 'page' as page`;

/**
 * ADR-087 §4: a document with access groups is visible only to a caller holding one of them. The
 * groups come from the verified identity the platform passes in, never from a model or a request
 * body; with none, only documents open to everyone match.
 */
const visibleTo = (groups: readonly string[] = []) =>
  groups.length
    ? sql`(cardinality(d.access_groups) = 0 or d.access_groups && array[${sql.join(
        groups.map((g) => sql`${g}`),
        sql`, `,
      )}]::text[])`
    : sql`cardinality(d.access_groups) = 0`;
const JOINS = sql`kb_chunks c join knowledge_bases k on k.id = c.kb_id and k.workspace_id = c.workspace_id join kb_documents d on d.id = c.document_id and d.workspace_id = c.workspace_id`;

/**
 * ADR-138: the thirty chunks whose words say the most. Each word counts by how often the chunk holds
 * it (`ts_rank`, which flattens repeats) times how few of the searched chunks hold it at all. Without
 * the second part a chunk that says "price" five times beat the one about the course that was named.
 *
 * Length is left out: the chunker makes chunks of about one size, and dividing by it lost answers.
 * Every chunk's vector is read once (`offset 0` keeps the decompressed copy), because row-level
 * security keeps Postgres from using the index on `lex`, and reading it once per word is slower than
 * the ranking this replaced. Each word is its own parameter.
 */
function lexicalQuery(words: readonly string[], where: SQL): SQL {
  const col = (prefix: "f" | "w", i: number) => sql.raw(`${prefix}${i}`);
  const each = (render: (i: number, word: string) => SQL, by: SQL) =>
    sql.join(
      words.map((word, i) => render(i, word)),
      by,
    );
  return sql`with found as materialized (
    select c.id, ${each((i, word) => {
      const q = sql`plainto_tsquery('simple', ${word})`;
      // ts_rank gives a token of two words a trace above zero when only one is there.
      return sql`case when l.v @@ ${q} then ts_rank(l.v, ${q}) else 0 end as ${col("f", i)}`;
    }, sql`, `)}
    from ${JOINS} cross join lateral (select c.lex || ''::tsvector as v offset 0) l where ${where}
  ), held as (
    select count(*) as n, ${each((i) => sql`count(*) filter (where ${col("f", i)} > 0) as ${col("w", i)}`, sql`, `)} from found
  ), best as (
    select found.id, ${each(
      (i) => sql`${col("f", i)} * ln(1 + (n - ${col("w", i)} + 0.5) / (${col("w", i)} + 0.5))`,
      sql` + `,
    )} as score
    from found cross join held where ${each((i) => sql`${col("f", i)} > 0`, sql` or `)}
    order by score desc, found.id limit 30
  )
  select ${COLUMNS}, best.score from best join kb_chunks c on c.id = best.id
    join kb_documents d on d.id = c.document_id and d.workspace_id = c.workspace_id
    order by best.score desc, c.id`;
}

/** Both legs share one parameterized predicate and the active index version (architecture §8.2). */
export async function searchCandidates(
  tx: Tx,
  botId: string,
  input: {
    kbIds: readonly string[];
    vector: number[];
    tokens: string[];
    filters?: SearchFilters;
    /** The caller's verified groups (ADR-087 §4); set by the platform, never by a model. */
    accessGroups?: readonly string[];
  },
) {
  if (!input.kbIds.length) return { dense: [], lexical: [] };
  if (input.vector.length !== 1024 || input.vector.some((n) => !Number.isFinite(n)))
    throw new AppError("validation_failed");
  const ids = sql.join(
    input.kbIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const filters = [
    sql`k.bot_id = ${botId}`,
    sql`c.kb_id in (${ids})`,
    sql`c.index_version = k.index_version`,
    sql`d.status = 'ready'`,
    visibleTo(input.accessGroups),
  ];
  const f = input.filters;
  if (f?.tags)
    filters.push(
      sql`d.tags && array[${sql.join(
        f.tags.map((tag) => sql`${tag}`),
        sql`, `,
      )}]::text[]`,
    );
  if (f?.updatedAfter) filters.push(sql`d.updated_at >= ${f.updatedAfter}::timestamptz`);
  if (f?.documentIds)
    filters.push(
      sql`c.document_id in (${sql.join(
        f.documentIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  if (f?.sourceIds)
    filters.push(
      sql`d.source_id in (${sql.join(
        f.sourceIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  if (f?.languages)
    filters.push(
      sql`d.lang in (${sql.join(
        f.languages.map((lang) => sql`${lang}`),
        sql`, `,
      )})`,
    );
  const where = sql.join(filters, sql` and `);
  const columns = COLUMNS;
  const joins = JOINS;
  const vector = `[${input.vector.join(",")}]`;
  await tx.execute(sql`set local hnsw.iterative_scan = 'relaxed_order'`);
  // Relaxed HNSW scans may emit slightly out of order; materialize then order the returned set.
  const dense = await tx.execute(sql`with nearest as materialized (
    select ${columns}, c.embedding <=> ${vector}::vector as distance
    from ${joins} where ${where} and c.embedding is not null
    order by c.embedding <=> ${vector}::vector limit 30
  ) select *, 1 - distance as score from nearest order by distance + 0, "chunkId"`);
  // Any of the query's words, not all of them: a question of nine words matched no chunk when every
  // word had to be present (the Engosoft pilot, 2026-11-30).
  const words = [...new Set(input.tokens)].slice(0, 32);
  const lexical = words.length ? await tx.execute(lexicalQuery(words, where)) : { rows: [] };
  return {
    dense: dense.rows.map((row) => SearchCandidate.parse(row)),
    lexical: lexical.rows.map((row) => SearchCandidate.parse(row)),
  };
}

/**
 * ADR-087 §1: the chunks at ordinal ±1 of each reference, from the KB's active index version and
 * ready documents, under the same bot boundary as `searchCandidates`. One query for every reference.
 */
export async function searchNeighbours(
  tx: Tx,
  botId: string,
  kbIds: readonly string[],
  refs: readonly { documentId: string; ordinal: number }[],
  accessGroups: readonly string[] = [],
) {
  const pairs = refs.flatMap((r) => [
    [r.documentId, r.ordinal - 1],
    [r.documentId, r.ordinal + 1],
  ]);
  const wanted = pairs.filter(([, ordinal]) => (ordinal as number) >= 0).slice(0, 200);
  if (!wanted.length || !kbIds.length) return [];
  const ids = sql.join(
    kbIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const list = sql.join(
    wanted.map(([documentId, ordinal]) => sql`(${documentId}, ${ordinal}::integer)`),
    sql`, `,
  );
  const rows = await tx.execute(sql`select ${COLUMNS}, 0 as score from ${JOINS}
    where k.bot_id = ${botId} and c.kb_id in (${ids}) and c.index_version = k.index_version
      and d.status = 'ready' and ${visibleTo(accessGroups)} and (c.document_id, c.ordinal) in (${list})
    order by c.document_id, c.ordinal`);
  return rows.rows.map((row) => SearchCandidate.parse(row));
}
