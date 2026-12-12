import { AppError } from "@wakeel/contracts";
import { Tiktoken } from "js-tiktoken/lite";
import cl100k from "js-tiktoken/ranks/cl100k_base";
import { CHUNK_DEFAULTS, type ChunkOptions, estimateTokens } from "./chunk";

/**
 * Token counting for an embedding model (ADR-087 §2). OpenAI's `text-embedding-3-*` and ada models
 * use `cl100k_base`, which we count exactly in-process; any other model falls back to the estimate.
 * Measured on the realistic set, the estimate is 1.86× low for Arabic under cl100k (1.48 characters
 * per token), so exact counts matter for usage, context budgets and the model's input limit.
 */
export interface TokenCounter {
  /** The tokenizer used, for traces and reports. */
  readonly encoding: "cl100k_base" | "estimate";
  count(text: string): number;
  /** The most tokens one embedding input may have; inputs over it are refused before the call. */
  readonly maxInput: number;
}

let cl100kEncoder: Tiktoken | undefined;

const EXACT: { match: RegExp; maxInput: number }[] = [
  { match: /^text-embedding-(3-(small|large)|ada-002)$/, maxInput: 8191 },
];

/** The model id without its `provider:` prefix, as knowledge bases store it. */
const modelId = (ref: string) => ref.slice(ref.indexOf(":") + 1);

export function tokenCounter(embeddingModel: string): TokenCounter {
  const known = EXACT.find((e) => e.match.test(modelId(embeddingModel)));
  if (!known) return { encoding: "estimate", count: estimateTokens, maxInput: 8191 };
  cl100kEncoder ??= new Tiktoken(cl100k);
  const encoder = cl100kEncoder;
  // Special-token text in a document ("<|endoftext|>") is counted as plain text, not refused.
  return { encoding: "cl100k_base", count: (text) => encoder.encode(text, [], []).length, maxInput: known.maxInput };
}

/**
 * Chunk options for a knowledge base's embedding model. With an exact counter the target and
 * maximum are 650 and 900 cl100k tokens: on the realistic set that gives the same 156 chunks as the
 * estimate's 350 and 500, so retrieval behaves as the golden sets measured it while counts become
 * exact. Changing the size itself is a separate change gated on the model-backed suite.
 */
export function chunkOptionsFor(embeddingModel: string): ChunkOptions {
  const counter = tokenCounter(embeddingModel);
  if (counter.encoding === "estimate") return CHUNK_DEFAULTS;
  return { targetTokens: 650, maxTokens: 900, overlap: CHUNK_DEFAULTS.overlap, countTokens: counter.count };
}

/** Refuses any embedding input over the model's limit, so a bad chunk fails its stage with a code. */
export function assertEmbeddable(inputs: readonly string[], counter: TokenCounter): void {
  for (const input of inputs)
    if (counter.count(input) > counter.maxInput)
      throw new AppError("payload_too_large", { limit: `${counter.maxInput} tokens` });
}
