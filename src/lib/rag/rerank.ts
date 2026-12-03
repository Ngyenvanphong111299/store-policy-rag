import type { Chunk } from "./types";
import { stem, tokenize } from "./tokenize";

/**
 * Lightweight lexical reranker on top of fused hybrid scores.
 * Boosts: product/SKU exact hits, section-title overlap, multi-term coverage.
 */
export function rerankScore(
  query: string,
  chunk: Chunk,
  fusedScore: number,
): { score: number; reasons: string[] } {
  const qTokens = tokenize(query);
  const qSet = new Set(qTokens);
  const reasons: string[] = [];
  let boost = 0;

  const titleTokens = new Set(tokenize(`${chunk.docTitle} ${chunk.section}`));
  let titleHits = 0;
  for (const t of qSet) {
    if (titleTokens.has(t)) titleHits++;
  }
  if (titleHits > 0) {
    boost += 0.15 * titleHits;
    reasons.push(`title/section overlap ×${titleHits}`);
  }

  const lowerQ = query.toLowerCase();
  const lowerTitle = chunk.docTitle.toLowerCase();
  if (lowerQ.includes(lowerTitle) || lowerTitle.split(/\s+/).every((w) => w.length < 3 || lowerQ.includes(w))) {
    if (lowerTitle.length > 8 && lowerQ.includes(lowerTitle.slice(0, Math.min(12, lowerTitle.length)))) {
      boost += 0.35;
      reasons.push("product name match");
    }
  }

  // SKU / doc id patterns like VD-RET-05
  const skuMatch = query.toUpperCase().match(/VD-[A-Z]+-\d+/);
  if (skuMatch && (chunk.docId === skuMatch[0] || chunk.text.includes(skuMatch[0]))) {
    boost += 0.5;
    reasons.push(`SKU ${skuMatch[0]}`);
  }

  const bodyTokens = new Set(chunk.tokens);
  let coverage = 0;
  for (const t of qSet) {
    if (bodyTokens.has(t)) coverage++;
  }
  const covRatio = qSet.size ? coverage / qSet.size : 0;
  if (covRatio >= 0.5) {
    boost += 0.2 * covRatio;
    reasons.push(`term coverage ${(covRatio * 100).toFixed(0)}%`);
  }

  // Policy intent keywords
  const policyHints: Record<string, string[]> = {
    shipping: ["ship", "shipping", "delivery", "transit", "carrier", "international"],
    returns: ["return", "refund", "exchange", "store credit"],
    warranty: ["warranty", "guarantee", "defect", "quality claim"],
    "ingredients-allergens": ["allergen", "allerg", "ingredient", "pregnan", "oat", "shea", "fragrance"],
    faq: ["vegan", "cruelty", "sample", "rosacea", "account", "payment"],
  };
  for (const [doc, hints] of Object.entries(policyHints)) {
    if (chunk.docId === doc) {
      const hit = hints.some((h) => lowerQ.includes(h) || qSet.has(stem(h)));
      if (hit) {
        boost += 0.25;
        reasons.push(`policy intent → ${doc}`);
      }
    }
  }

  return { score: fusedScore + boost, reasons };
}
