# ADR-087 — Enterprise knowledge layer

Status: accepted (Eyad, 2026-12-12: "موافق على الـ ADRs التلاتة، كمّل") · Date: 2026-12-12 · Amends ADR-007 §5, ADR-043 · Supersedes ADR-059 (PR #147) · Build-plan rows: 8.13–8.20

## Context

Wakeelk now sells to large companies, not small shops (2026-12-12). A knowledge base for one of them is
tens of thousands of documents from SharePoint, Drive and Confluence, read by agents that answer
thousands of customers and employees a day, where a wrong price or a policy that one department
must not see is a real incident.

What we have is a sound base:

- a staged ingestion pipeline (fetch → parse → normalise → chunk → embed → index), one BullMQ job
  per stage, five retries, idempotent by content hash (`apps/worker/src/kb/ingest.ts`);
- a structure-aware chunker (350 estimated tokens, 500 max, 15 % overlap, tables kept whole);
- hybrid search: HNSW cosine on 1,024-dimension vectors plus a `simple` tsvector on our Arabic
  normaliser, RRF (k = 60), a reranker with a 2.5 s deadline and a fused-order fallback;
- the per-document chunk swap already runs in one transaction (`replaceChunks`).

It has eight gaps for that customer:

| # | Gap | Evidence |
|---|---|---|
| 1 | A chunk is retrieved alone and does not say what it is about | Lexical proxy below: follow-up recall@5 0.12 as asked; neighbour chunks hold the rest of the answer |
| 2 | Chunk size is an estimate, not the embedding model's tokens | `estimateTokens` (2.5 Arabic chars per token); no hard check against the model's input limit |
| 3 | Follow-ups are searched as asked | "طب وبكام؟" names no course; follow-up recall@5 0.12 → 0.48 with the conversation |
| 4 | No metadata or access filters beyond document, source and language | Every caller sees every chunk of every attached KB |
| 5 | A document has no version history | We cannot say what the agent knew when it answered on a given day |
| 6 | Sources are files, text, URLs, sitemaps and crawls only | Enterprises keep knowledge in SharePoint, Google Drive, Confluence and Notion |
| 7 | Retrieval changes are measured only when someone has model keys | `pnpm evals:retrieval` needs OpenAI and a reranker; `pnpm check` measures nothing |
| 8 | No stated limits for a large tenant | One workspace can fill the ingest queue; HNSW memory is unplanned |

### The measurement this ADR starts from

`packages/retrieval/evals/lexical-proxy.ts` runs the realistic golden set (ADR-056, 200 questions,
twelve long course pages, four locales) through BM25 over exactly the tokens production indexes.
It needs no keys. It measures the lexical leg only, so absolute values are low; the deltas are the
point. Recall@5 counts a question as recalled when a relevant chunk reaches the model.

| Variant | All | Single | Follow-up | Table | Near-miss | MSA | Egyptian | Gulf | Code-switched |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Today (heading path + text, follow-up as asked) | 0.48 | 0.66 | 0.12 | 0.72 | 0.47 | 0.64 | 0.48 | 0.54 | 0.27 |
| + document title in the index | 0.49 | 0.66 | 0.14 | 0.72 | 0.47 | 0.64 | 0.50 | 0.54 | 0.27 |
| + conversation in the follow-up query | 0.59 | 0.66 | 0.48 | 0.72 | 0.47 | 0.70 | 0.59 | 0.71 | 0.34 |
| + neighbour expansion | 0.67 | 0.66 | 0.72 | 0.72 | 0.53 | 0.84 | 0.64 | 0.76 | 0.44 |

Code-switched questions stay lowest: the course is found but the section is not, because the intent
is in English ("instructor", "prerequisites", "final project") and the page is in Arabic. The dense
leg is what bridges that; contextual headers (§1) are the second bridge.

## Requirements

Functional: ingest and keep in sync enterprise sources; answer with the passage and its neighbours;
filter by metadata and by who is asking; show which version of a document an answer came from;
gate every retrieval change on a measured number.

Non-functional, per large tenant (assumptions, to confirm with the first enterprise customer):

- corpus: 50,000 documents × ~6,000 tokens = 300 M tokens ≈ 1 M chunks at 350 tokens with overlap;
- change rate: 2 % of documents a day (1,000 documents, ~20,000 chunks);
- search: 20 searches per second at peak per tenant, p95 retrieval under 500 ms without the reranker
  and under 3 s with it;
- isolation: RLS on every table (unchanged), no cross-tenant queue starvation.

Out of scope: a dedicated vector database, GraphRAG, semantic answer caching, fine-tuned embedders.
Each needs an eval delta first (ADR-059 §4 reasoning stands).

## Back of the envelope

Storage per chunk: vector 1,024 × 4 B = 4 KB; text and normalised text ≈ 2 × 1.8 KB (Arabic is two
bytes a character in UTF-8, ~900 characters per chunk); tsvector ≈ 1 KB; row overhead and metadata
≈ 0.5 KB; HNSW graph ≈ 4 KB + 2 × m × 8 B ≈ 4.3 KB. About **13 KB per chunk**, **13 GB per 1 M-chunk
tenant**. Twenty such tenants is ~260 GB: one Postgres instance holds it, but the HNSW graphs
(~86 GB) do not stay in memory on a 32–64 GB instance. Storing vectors as `halfvec(1024)` halves
vectors and graph (~2 KB + 2.2 KB) at a recall cost that must be measured (§8).

Embedding a 1 M-chunk tenant: 300 M tokens × $0.13 per M (`text-embedding-3-large`) ≈ **$39 once**,
and 6 M tokens a day of changes ≈ $0.80/day. The binding limit is provider throughput, not money: at
1 M tokens per minute the first load takes ~5 hours; at 64 chunks per batch and ~300 ms per batch a
single embed worker does ~200 chunks/s, so four concurrent embed jobs saturate 1 M TPM.

Contextual headers (§1, opt-in): per chunk ~400 uncached input tokens + ~60 output tokens on the
utility model, plus the cached document. For 1 M chunks ≈ 400 M input + 60 M output + cached reads,
roughly **$100–200 once** on a small model. Worth it for curated KBs, not for a 50,000-page crawl by
default.

Query path: embed the query (50–300 ms, cacheable), dense and lexical legs (5–50 ms each, parallel),
neighbour fetch (one indexed query on `(document_id, index_version, ordinal)`, ~5 ms), reranker
(≤ 2.5 s deadline, fused-order fallback). Neighbour expansion adds one round trip, not one per chunk.

## Decision

### 1. Contextual chunks and neighbour expansion (absorbs ADR-059 steps 1–3)

- **Document title in the index.** The embedded and lexical text becomes
  `title › heading path \n text`. New ingests use it at once; existing documents pick it up on their
  next re-ingest (same embedding model, so old and new vectors stay comparable). The proxy shows a
  small gain alone (+0.01); it matters more for dense search, where "السعر 5,000 جنيه" under
  "الأسعار" says nothing about which course.
- **Neighbour expansion at read time.** After rerank picks `topK` chunks, one query loads the
  chunks at ordinal ±1 in the same document, index version and heading path. Touching chunks merge
  into one passage, the 15 % overlap is removed, and each passage is capped at 900 estimated tokens
  (the matched chunk stays whole). The passage keeps the matched chunk's citation and lists the ids it
  added in `meta.expandedFrom`. `SearchRequest.expand: "none" | "neighbours"`, default `"none"` so
  the card engine does not change; Studio v2 agents (ADR-079) send `"neighbours"`.
- **LLM contextual headers, opt-in per KB** (`KbSettings.contextualHeaders`, default false): at the
  embed stage the utility model writes one sentence (≤ 40 words) per chunk saying what it is about
  within its document, in the document's language, followed by the key terms in English when the
  document is Arabic (this targets the code-switched gap). Stored in `kb_chunks.context`, prepended
  to the embedded and lexical text, shown in the chunk inspector. Document and chunk are passed as
  data. Cost is metered as ingestion usage, never as conversations. A failed call fails the stage
  with a code; a chunk is never indexed without its header while the setting is on.

### 2. Tokenizer-based sizing

- Chunk sizes are counted in the embedding model's tokens when we have its tokenizer in-process:
  `js-tiktoken` (MIT, already in the lockfile through LangChain) with `cl100k_base` for OpenAI
  `text-embedding-3-*`. Other models fall back to the current estimate.
- Measured on the realistic set: the estimate is **1.86× low** for Arabic under `cl100k_base`
  (1.48 characters per token, not 2.5). A chunk sized at "350" is really ~650 tokens, so usage and
  context budgets were about half the truth.
- With the exact counter the chunker targets **650 and caps at 900** `cl100k` tokens: on the
  realistic set that gives the same 156 chunks as the estimate's 350/500 (350/500 exact would give
  178 smaller chunks). Retrieval therefore behaves as the golden sets measured it while
  `kb_chunks.token_count`, ingestion usage and context budgets become exact. Changing the chunk size
  itself is a separate change, gated on the model-backed suite.
- No embedding input may exceed the model's limit (8,191 for `text-embedding-3-*`): the embed stage
  refuses it with `payload_too_large` before the call.

### 3. Conversational query rewriting

- Studio v2 agents already write the search query themselves in the same model call (no extra hop).
  The knowledge tool's `query` description now requires a standalone query that names what the
  conversation refers to (the course, product or order), in the customer's language, keeping names
  and codes as written.
- The card engine's automatic search keeps ADR-055's utility-model rewrite.
- The model-backed suite already measures both (`--rewrite-model`); the offline proxy measures the
  upper bound with the conversation's opener (0.12 → 0.48 on follow-ups).

### 4. Metadata and access filters

- `kb_documents` gains `tags text[]` and `access_groups text[]` (default empty = everyone), both with
  GIN indexes. Tags come from the source (folder, space, label) or are set in Studio.
- `SearchFilters` gains `tags` (any of) and `updatedAfter`. Both legs apply every filter inside the
  SQL, as ADR-043 requires.
- **Access filters are enforced by the platform, never by the prompt.** The caller's groups come from
  the conversation's verified identity (Bridge `user.groups`, signed by the tenant) and are added to
  the SQL as `access_groups = '{}' or access_groups && $groups`. A model can narrow a search; it can
  never widen it. Until the Bridge carries groups, documents with access groups are excluded from
  every search, so turning the feature on can only hide content, never leak it.
- With selective filters HNSW returns too few rows; we keep `hnsw.iterative_scan = relaxed_order`
  (already set) and add `hnsw.ef_search` per query (§8).

### 5. Document versions

- A `kb_document_versions` table (workspace-scoped, RLS forced): `document_id`, `version`,
  `content_hash`, `parsed_key`, `chunk_count`, `token_count`, `index_version`, `indexed_at`.
- The index stage inserts the version row in the same transaction that swaps the chunks, so search
  sees the old version or the new one, never a mix. `kb_documents.current_version` points at it.
- Every retrieved passage carries `meta.version`, so a trace shows which version answered.
- History keeps the last 20 versions per document; parsed artifacts are kept per content hash and
  expire with the version row.

### 6. Enterprise sources

New source kinds `sharepoint`, `google_drive`, `confluence`, `notion`:

- OAuth per workspace, tokens stored as secrets (ADR-007 §6), every request through `apps/egress`.
- Incremental sync with each API's change feed (Microsoft Graph delta, Drive changes, Confluence CQL
  on `lastmodified`, Notion `last_edited_time`), scheduled by `kb-sync`, plus a full reconciliation
  weekly to catch deletions the feed missed.
- The source's own permissions map to `access_groups` (§4) and its folders or spaces to `tags`.
- Deleted upstream means deleted here, within one sync interval.

### 7. Limits for a large tenant

- Per-workspace ingest concurrency: at most 4 running `kb-ingest` jobs per workspace (BullMQ group
  concurrency, or a per-workspace semaphore in Redis), so one tenant's 50,000-document import cannot
  starve another's ten-file upload.
  - **Amended 2026-12-12 (p26-2), after a live 150-page crawl:** the 4 slots applied to every stage,
    so fetch, parse, normalise, chunk and index waited behind embedding although they spend no
    tokens. The 4 now apply only to stages that call a model (`embed`, which also writes the
    opt-in contextual headers). Every other stage shares a per-workspace work pool of 12. Both
    pools still keep one tenant from filling the worker. The reason for the 4 (saturating 1 M TPM)
    is unchanged.
- A global token bucket per embedding provider keeps the platform under its tokens-per-minute
  (platform-managed keys, 2026-12-12).
- Plan limits (ADR-085) gain `kbChunks` and `kbDocuments`; ingestion refuses beyond them with
  `quota_exceeded` and a fix.
- HNSW: keep `m = 16, ef_construction = 128`; set `hnsw.ef_search` to 100 per query, tuned against
  exact search on the realistic set. Above 2 M chunks on one instance, move vectors to `halfvec`
  (measured first) and partition `kb_chunks` by workspace hash.

### 8. The retrieval gate

- **Offline, every PR** (`pnpm check`): the lexical proxy runs the realistic set and fails if any
  slice or locale drops below the recorded floor. It needs no keys and takes under a second.
- **Model-backed, nightly and on demand**: `pnpm evals:retrieval --set realistic` with the platform's
  keys; ADR-056 G1 (recall@5 ≥ 0.90 per answerable slice) applies; reports are committed.
- Every change to chunking, the embedded text, the normaliser, fusion, the reranker, `ef_search` or
  rewriting must show both reports before and after in its PR.

## Decisions at a glance

| Decision | Solves | Worsens | Change it when… |
|---|---|---|---|
| Neighbour expansion at read time, not parent-child re-chunking | Answers split over chunks, with no re-index | One more query per search (~5 ms); longer passages in the prompt | Model-backed follow-up and table slices stay under 0.90 with expansion on |
| Contextual headers opt-in, not default | Code-switched and near-miss recall where KBs are curated | Ingestion cost ~$100–200 per 1 M chunks; a utility call per chunk | Model-backed code-switched recall gains ≥ 0.05 on two customer KBs: make it the default for KBs under 100,000 chunks |
| Tokenizer in-process for OpenAI embedders only, chunk boundaries kept | Exact usage and limits with no change to what retrieval measured | Two counting paths; chunks stay ~650 real tokens | The model-backed suite shows smaller chunks gain recall, or the default embedder changes to one without a JS tokenizer |
| Access groups in SQL from the verified identity | No prompt can widen what a user sees | Needs the Bridge to carry signed groups; until then grouped docs are hidden | A customer needs per-chunk (not per-document) permissions |
| Postgres + pgvector, not a vector database | One store, RLS, transactions with the chunk swap | HNSW memory per instance | HNSW for the largest tenants exceeds 50 % of instance memory after `halfvec` |
| Per-workspace ingest concurrency of 4 | Fairness between tenants | A single large import takes longer | Provider TPM grows enough that four jobs no longer saturate it |

**Weakest point:** HNSW memory. At ~20 tenants of 1 M chunks the graphs no longer fit in memory and
p95 search latency climbs with disk reads. The move then is `halfvec`, per-workspace partitions, and
if that is not enough, a read replica dedicated to vector search.

## Consequences

Contracts (additive): `SearchRequest.expand`; `SearchFilters.tags`, `SearchFilters.updatedAfter`;
`SearchCandidate.ordinal`; `KbSettings.contextualHeaders`; `Passage.meta.expandedFrom` and
`meta.version`; source kinds for §6 when built.

Migrations (forward-only, RLS forced, two-tenant tests): `0029` adds `kb_documents.tags`,
`kb_documents.access_groups`, `kb_documents.current_version` and the `kb_document_versions` table;
a later one adds `kb_chunks.context` with §1's headers.

Build-plan rows, in this order:

- **8.13** — document title in the index and neighbour expansion;
- **8.14** — tokenizer-based sizing;
- **8.15** — standalone queries in the agent knowledge tool;
- **8.16** — tags, `updatedAfter`, access groups (hidden until the Bridge carries groups) and versions;
- **8.17** — the offline retrieval gate in `pnpm check`;
- **8.18** — LLM contextual headers (needs the platform model gateway);
- **8.19** — per-workspace ingest concurrency and the provider token bucket;
- **8.20** — SharePoint, Google Drive, Confluence and Notion sources.

## Answers (Eyad, 2026-12-12)

All three recommendations were accepted:

1. **Access groups:** a document with access groups is hidden from every search until the Bridge
   sends the user's verified groups. Built in 8.16; the Bridge side is 8.21.
2. **Contextual headers (AI-written chunk summaries):** opt-in per knowledge base
   (`KbSettings.contextualHeaders`, default false).
3. **First connector:** SharePoint (Microsoft Graph), then Google Drive, Confluence and Notion.

Build order after 8.13–8.17: 8.19 per-workspace ingest concurrency, 8.18 contextual headers,
8.21 Bridge user groups, 8.20 SharePoint, then 8.22 Studio fields for tags and access groups.
