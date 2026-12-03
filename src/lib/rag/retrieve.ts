import { bm25Scores, buildBm25Index, type Bm25Index } from "./bm25";
import { loadAllChunks } from "./documents";
import { buildDenseIndex, cosine, embedTokens } from "./embeddings";
import { tokenize } from "./tokenize";
import { rerankScore } from "./rerank";
import type { Chunk, ScoredChunk } from "./types";

export interface RetrievalIndex {
  chunks: Chunk[];
  bm25: Bm25Index;
  dense: Float32Array[];
}

let cached: RetrievalIndex | null = null;

export function getIndex(): RetrievalIndex {
  if (cached) return cached;
  const chunks = loadAllChunks();
  const bm25 = buildBm25Index(chunks);
  const dense = buildDenseIndex(chunks.map((c) => c.tokens));
  cached = { chunks, bm25, dense };
  return cached;
}

/** Reset cache (tests) */
export function resetIndexCache(): void {
  cached = null;
}

function normalize(scores: number[]): number[] {
  const max = Math.max(...scores, 0);
  if (max <= 0) return scores.map(() => 0);
  return scores.map((s) => s / max);
}

export interface RetrieveOptions {
  topK?: number;
  bm25Weight?: number;
  denseWeight?: number;
  candidatePool?: number;
}

/**
 * Hybrid retrieval: BM25 + hashed dense cosine, then lexical rerank.
 * Defaults: 0.45 BM25 + 0.55 dense on a pool of 24, return topK=6.
 */
export function retrieve(
  query: string,
  opts: RetrieveOptions = {},
): ScoredChunk[] {
  const {
    topK = 6,
    bm25Weight = 0.45,
    denseWeight = 0.55,
    candidatePool = 24,
  } = opts;

  const { chunks, bm25, dense } = getIndex();
  const qTokens = tokenize(query);
  const qVec = embedTokens(qTokens);

  const bm25Raw = bm25Scores(qTokens, bm25);
  const denseRaw = dense.map((v) => cosine(qVec, v));
  const bm25N = normalize(bm25Raw);
  const denseN = normalize(denseRaw);

  const fused = chunks.map((chunk, i) => ({
    chunk,
    i,
    bm25Score: bm25Raw[i],
    denseScore: denseRaw[i],
    fused: bm25Weight * bm25N[i] + denseWeight * denseN[i],
  }));

  fused.sort((a, b) => b.fused - a.fused);
  const pool = fused.slice(0, Math.min(candidatePool, fused.length));

  const reranked: ScoredChunk[] = pool.map((item) => {
    const { score, reasons } = rerankScore(query, item.chunk, item.fused);
    return {
      ...item.chunk,
      score,
      bm25Score: item.bm25Score,
      denseScore: item.denseScore,
      rerankScore: score,
      reasons,
    };
  });

  reranked.sort((a, b) => b.score - a.score);
  return reranked.slice(0, topK);
}
