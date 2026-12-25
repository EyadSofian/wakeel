# ADR-138: Rank words by how rare they are

**Status:** proposed, 2026-12-25. Eyad asked for better ranking and for improving what we have before changing a model.
**Changes:** architecture §8.2 step 2; ADR-007 decision 3, which deferred this until there was evidence.
**Builds on:** ADR-056 (the realistic questions), ADR-087 §8 (the offline gate)

## Context

Search has a meaning leg (vectors), a words leg, a fusion of the two, and then a reranker. **Production has no reranker** (ADR-111), so the fused order is what the agent reads.

Three things came out of measuring it:

1. The words leg used `ts_rank_cd`, which counts every word the same. In "كم سعر كورس ريفيت؟", a chunk that repeats "سعر" beat the chunk about the course.
2. The offline gate scored with BM25, which production never ran. It reported better follow-up results than customers got, and could not show point 1.
3. The index on `kb_chunks.lex` is not used by live searches. Row-level security makes Postgres check the workspace before it runs a text match, so it reads the knowledge base's chunks one by one. This was already so.

## Options

| Option | Result |
|---|---|
| `ts_rank`, one word changed | Better and fastest. Still treats "how much" and a course's name alike |
| BM25 as published | Worse than `ts_rank` here. It divides by length, and our chunks are already about one size |
| **`ts_rank` for each word, times the word's rarity** | Best overall. Chosen |
| Change the fusion weights | No clear gain on stored real embeddings, so unchanged |
| Turn on a paid reranker | A new vendor sees customer text, and nothing shows it wins on Egyptian and Gulf Arabic. Left for a measured trial |
| A BM25 extension or a search engine | One more system to run, for what one query does |

## Decision

- A chunk's word score is the sum, over the question's words, of `ts_rank` for that word times `ln(1 + (n - held + 0.5) / (held + 0.5))`. `n` is the number of chunks being searched and `held` is how many hold the word.
- The counts use the same filters as the search, so they include only what this caller may see.
- Each chunk's vector is read once.
- The offline gate uses the same formula. A test runs the real query over the same questions and requires the same scores.

No data changes: nothing is re-indexed and no migration runs.

## Measurements

170 answerable questions over twelve long course pages. The words leg alone, with neighbours. The number is how often the answer is in the first five passages.

| | Before | After |
|---|---:|---:|
| Complete questions, all | 0.62 | **0.82** |
| Follow-ups | 0.32 | 0.64 |
| Tables | 0.72 | 0.88 |
| Near misses | 0.57 | 0.83 |
| Egyptian | 0.57 | 0.84 |
| Gulf | 0.78 | 0.83 |
| Arabic mixed with English | 0.41 | 0.71 |
| Questions exactly as typed, all | 0.57 | **0.68** |
| Gulf questions exactly as typed | 0.66 | 0.63 |

"Complete" means a follow-up is searched with the message before it. As typed, follow-ups stay at 0.16: "طب وبكام؟" names nothing to find. The Gulf row is one question lost of 41, and the only slice that went down.

Both legs together, on the 240 short passages with stored real embeddings and no reranker: 0.983 before, 0.996 after. That set was already easy.

Time for the words query, with row-level security, on made-up text:

| Chunks | Question | Before | After |
|---|---|---:|---:|
| 10,000 | 6 words | 46 ms | 40 ms |
| 10,000 | 12 words | 106 ms | 50 ms |
| 10,000 | 3 rare words | 15 ms | 32 ms |
| 100,000 | 6 words | 443 ms | 376 ms |
| 100,000 | 12 words | 1,050 ms | 468 ms |
| 100,000 | 3 rare words | 141 ms | 306 ms |

## What this does not show

- Both sets are fictional and written by us. The formula was chosen on the first one, so expect a smaller gain on real conversations.
- The realistic set has not been run with real embeddings since this change. That needs model keys: `pnpm evals:retrieval`.

## Consequences

- The gate's floors are not comparable with the earlier ones. Two follow-up floors are lower, because the old formula flattered them; on the live query one stayed the same and the other doubled.
- A question made only of rare words costs more than before.
- Above about 100,000 chunks in one search, the words leg needs an index that works with row-level security. That is a security decision and gets its own ADR.
- Next, with keys: measure Voyage and Cohere rerankers on these questions, then decide.
