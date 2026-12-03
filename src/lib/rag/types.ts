export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  size: string;
  skinTypes: string[];
  keyIngredients: string[];
  allergens: string[];
  description: string;
  usage: string;
  inStock: boolean;
  sku: string;
  restockNote?: string;
}

export interface Chunk {
  id: string;
  docId: string;
  docTitle: string;
  section: string;
  sourcePath: string;
  text: string;
  tokens: string[];
}

export interface ScoredChunk extends Chunk {
  score: number;
  bm25Score: number;
  denseScore: number;
  rerankScore: number;
  reasons: string[];
}

export interface Citation {
  docId: string;
  docTitle: string;
  section: string;
  sourcePath: string;
  chunkId: string;
  snippet: string;
}

export interface RagAnswer {
  answer: string;
  refused: boolean;
  citations: Citation[];
  retrieved: ScoredChunk[];
  mode: "gemini" | "offline";
  model: string;
  latencyMs: number;
}

export interface EvalCase {
  id: string;
  question: string;
  answerable: boolean;
  /** Doc IDs or product IDs that should appear in top-k retrieval */
  expectedDocIds: string[];
  /** Substrings that a correct answer should include (case-insensitive) */
  mustInclude?: string[];
  /** Substrings that a correct answer must NOT claim */
  mustNotInclude?: string[];
  notes?: string;
}

export interface EvalResult {
  id: string;
  question: string;
  answerable: boolean;
  retrievalHitAtK: boolean;
  citationCorrect: boolean;
  answerCorrect: boolean;
  refused: boolean;
  answer: string;
  citations: Citation[];
  topDocIds: string[];
  failures: string[];
}
