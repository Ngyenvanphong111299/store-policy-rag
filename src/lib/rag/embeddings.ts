import { uniqueTokens } from "./tokenize";

/**
 * Deterministic local embeddings (hashed bag-of-words + character n-grams).
 * Design choice: keep retrieval offline-capable and CI-friendly without a
 * paid embedding API. When GEMINI_API_KEY is set we still use these vectors
 * for hybrid retrieval so latency stays predictable; Gemini is used for
 * answer generation only.
 */
export const EMBED_DIM = 256;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addFeature(vec: Float32Array, feature: string, weight: number) {
  const h = hashString(feature);
  const idx = h % EMBED_DIM;
  const sign = h & 1 ? 1 : -1;
  vec[idx] += sign * weight;
}

export function embedTokens(tokens: string[]): Float32Array {
  const vec = new Float32Array(EMBED_DIM);
  const uniq = uniqueTokens(tokens);
  for (const t of uniq) {
    addFeature(vec, `t:${t}`, 1);
    if (t.length >= 3) {
      for (let i = 0; i <= t.length - 3; i++) {
        addFeature(vec, `ng:${t.slice(i, i + 3)}`, 0.35);
      }
    }
  }
  // L2 normalize
  let norm = 0;
  for (let i = 0; i < EMBED_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < EMBED_DIM; i++) vec[i] /= norm;
  return vec;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function buildDenseIndex(tokenLists: string[][]): Float32Array[] {
  return tokenLists.map(embedTokens);
}
