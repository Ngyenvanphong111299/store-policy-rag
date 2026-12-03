import type { Chunk } from "./types";

export interface Bm25Index {
  N: number;
  avgDl: number;
  docFreq: Map<string, number>;
  /** term -> chunkIndex -> tf */
  postings: Map<string, Map<number, number>>;
  docLens: number[];
}

const K1 = 1.2;
const B = 0.75;

export function buildBm25Index(chunks: Chunk[]): Bm25Index {
  const N = chunks.length;
  const docLens = chunks.map((c) => c.tokens.length);
  const avgDl = docLens.reduce((a, b) => a + b, 0) / Math.max(N, 1);
  const docFreq = new Map<string, number>();
  const postings = new Map<string, Map<number, number>>();

  chunks.forEach((chunk, i) => {
    const tf = new Map<string, number>();
    for (const t of chunk.tokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }
    for (const [term, count] of tf) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      if (!postings.has(term)) postings.set(term, new Map());
      postings.get(term)!.set(i, count);
    }
  });

  return { N, avgDl, docFreq, postings, docLens };
}

export function bm25Scores(
  queryTokens: string[],
  index: Bm25Index,
): number[] {
  const scores = new Array(index.N).fill(0);
  const seen = new Set(queryTokens);

  for (const term of seen) {
    const df = index.docFreq.get(term) ?? 0;
    if (df === 0) continue;
    const idf = Math.log(1 + (index.N - df + 0.5) / (df + 0.5));
    const posting = index.postings.get(term);
    if (!posting) continue;
    for (const [docIdx, tf] of posting) {
      const dl = index.docLens[docIdx];
      const denom = tf + K1 * (1 - B + B * (dl / index.avgDl));
      scores[docIdx] += idf * ((tf * (K1 + 1)) / denom);
    }
  }
  return scores;
}
