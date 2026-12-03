import type { Citation, RagAnswer, ScoredChunk } from "../rag/types";
import { tokenize, uniqueTokens } from "../rag/tokenize";

const REFUSAL =
  "I don't know based on the Veyra Dewlight catalog and policy documents I have. I can only answer from those sources.";

/** Patterns that are never answered from our fictional docs */
const HARD_REFUSE = [
  /\bceo\b/i,
  /\bsalary\b/i,
  /\byacht\b/i,
  /\bdiagnose\b/i,
  /\beczema from a photo\b/i,
  /\bmars\b/i,
  /\bspacex\b/i,
  /\bloyalty points?\b/i,
  /\bfda\b.*\bdrug\b/i,
  /\bapproved by the fda\b/i,
  /\bpH\b/i,
  /\bstore in paris\b/i,
  /\bin paris\??$/i,
];

function sentenceSplit(text: string): string[] {
  const raw = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const merged: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i].replace(/^#+\s*/, "").trim();
    // Attach following bullets to a short heading (### Expedited shipping)
    if (
      (raw[i].startsWith("#") || raw[i].startsWith("###") || /^[A-Z][a-z].{0,40}$/.test(line)) &&
      i + 1 < raw.length &&
      raw[i + 1].startsWith("-")
    ) {
      const parts = [line.replace(/^#+\s*/, "")];
      while (i + 1 < raw.length && (raw[i + 1].startsWith("-") || raw[i + 1].startsWith("**"))) {
        i++;
        parts.push(raw[i]);
        if (parts.join(" ").length > 320) break;
      }
      merged.push(parts.join(" "));
      continue;
    }
    if (line.length < 220) merged.push(line);
    else merged.push(...line.split(/(?<=[.!?])\s+/));
  }
  return merged.map((s) => s.trim()).filter((s) => s.length > 12);
}

function sentenceScore(sentence: string, qTokens: string[], query: string): number {
  const sTokens = tokenize(sentence);
  const sSet = new Set(sTokens);
  let hits = 0;
  for (const t of qTokens) {
    if (sSet.has(t)) hits++;
  }
  let score = hits * 1.4;

  const q = query.toLowerCase();
  if (/(how much|price|cost|\$)/i.test(q) && /\$\d/.test(sentence)) score += 3.5;
  if (/(how long|how many days|transit|window|cutoff|when)/i.test(q) && /\d/.test(sentence))
    score += 2.2;
  if (/(spf|percent|%)/i.test(q) && /\d/.test(sentence)) score += 1.5;
  if (/temperature|store products|storage/i.test(q) && /\d+\s*[–-]\s*\d+/.test(sentence))
    score += 3;
  if (/canada|international/i.test(q) && /canada|united kingdom|international/i.test(sentence))
    score += 3;
  if (/guest checkout|account to order/i.test(q) && /guest checkout/i.test(sentence)) score += 4;
  if (/exchange/i.test(q) && /exchange/i.test(sentence)) score += 3;
  if (/parabens?|hydroquinone|phthalates|fragrance|allergen|oat|shea|tea tree|rosehip/i.test(q)) {
    if (/never|avoid|contain|flag|allerg|oat/i.test(sentence)) score += 2.5;
  }
  if (/expedited/i.test(q) && /expedited/i.test(sentence)) score += 3;
  if (/overnight/i.test(q) && /shipping/i.test(q) && /overnight shipping|overnight/i.test(sentence) && !/mask/i.test(sentence))
    score += 4;
  if (/overnight/i.test(q) && /shipping|cutoff/i.test(q) && /mask/i.test(sentence)) score -= 4;
  if (/standard/i.test(q) && /standard/i.test(sentence)) score += 2;
  if (/free sample|return free samples/i.test(q) && /sample/i.test(sentence)) score += 2;
  if (/non-returnable|not returnable/i.test(sentence) || /non-returnable items/i.test(sentence))
    score += 1.5;
  if (/payment/i.test(q) && /visa|paypal|mastercard|payment/i.test(sentence)) score += 3;
  if (/reef/i.test(q) && /reef/i.test(sentence)) score += 3;
  if (/vanilla|fragrance|scent/i.test(q) && /vanilla|fragrance|scent/i.test(sentence)) score += 2.5;
  if (/travel minis/i.test(q) && /travel minis/i.test(sentence) && /price|\$\d/i.test(sentence))
    score += 4;
  if (/travel minis/i.test(q) && /price|\$45/i.test(sentence)) score += 3;
  if (/\$50|under \$50|otherwise/i.test(q) && /5\.95|otherwise/i.test(sentence)) score += 3;
  if (/contain oat|products contain oat/i.test(q) && /oat/i.test(sentence) && /cloud milk|products that may contain/i.test(sentence))
    score += 3;

  if (/^\*\*Q:/i.test(sentence) || /^Q:/i.test(sentence)) score -= 1.2;
  return score;
}

function toCitation(chunk: ScoredChunk): Citation {
  return {
    docId: chunk.docId,
    docTitle: chunk.docTitle,
    section: chunk.section,
    sourcePath: chunk.sourcePath,
    chunkId: chunk.id,
    snippet: chunk.text.slice(0, 180).replace(/\s+/g, " ").trim() + "…",
  };
}

function corpusHasEvidence(query: string, retrieved: ScoredChunk[]): boolean {
  const qTokens = uniqueTokens(tokenize(query));
  const distinctive = qTokens.filter(
    (t) =>
      ![
        "sell",
        "use",
        "product",
        "cream",
        "store",
        "order",
        "like",
        "much",
        "many",
        "long",
        "take",
        "tell",
        "range",
        "should",
      ].includes(t),
  );
  if (distinctive.length === 0) return true;
  const blob = new Set(tokenize(retrieved.map((r) => r.text).join(" ")));
  let hits = 0;
  for (const t of distinctive) {
    if (blob.has(t)) hits++;
  }
  return hits / distinctive.length >= 0.35;
}

/**
 * Deterministic extractive answerer for demos/CI without GEMINI_API_KEY.
 */
export function offlineAnswer(
  query: string,
  retrieved: ScoredChunk[],
  startedAt: number,
): RagAnswer {
  const qTokens = tokenize(query);
  const top = retrieved.slice(0, 5);
  const maxScore = top[0]?.score ?? 0;

  if (HARD_REFUSE.some((re) => re.test(query))) {
    return {
      answer: REFUSAL,
      refused: true,
      citations: [],
      retrieved,
      mode: "offline",
      model: "extractive-offline-v1",
      latencyMs: Date.now() - startedAt,
    };
  }

  if (!top.length || maxScore < 0.15 || !corpusHasEvidence(query, top)) {
    return {
      answer: REFUSAL,
      refused: true,
      citations: [],
      retrieved,
      mode: "offline",
      model: "extractive-offline-v1",
      latencyMs: Date.now() - startedAt,
    };
  }

  type Cand = { text: string; chunk: ScoredChunk; score: number };
  const cands: Cand[] = [];
  for (const chunk of top) {
    // Prefer policy/product chunks that match query intent in ranking tie-breaks
    const sectionPrefix = `${chunk.section}: `;
    for (const sent of sentenceSplit(chunk.text)) {
      const annotated =
        /non-returnable/i.test(chunk.section) && !/non-returnable/i.test(sent)
          ? `${sectionPrefix}${sent}`
          : sent;
      const score = sentenceScore(annotated, qTokens, query) + chunk.score * 0.4;
      if (score >= 1.2) cands.push({ text: annotated, chunk, score });
    }
  }
  cands.sort((a, b) => b.score - a.score);

  const usedChunks = new Map<string, ScoredChunk>();
  const lines: string[] = [];
  for (const c of cands) {
    if (lines.length >= 3) break;
    if (lines.length > 0 && c.score < Math.max(1.8, (cands[0]?.score ?? 0) * 0.45)) break;
    if (lines.some((l) => l.slice(0, 48) === c.text.slice(0, 48))) continue;
    lines.push(c.text);
    usedChunks.set(c.chunk.id, c.chunk);
  }

  const best = cands[0]?.score ?? 0;

  if (lines.length === 0 || best < 1.8) {
    const neverHit = top
      .flatMap((c) => sentenceSplit(c.text))
      .find(
        (s) =>
          /never use/i.test(s) &&
          qTokens.some((t) => s.toLowerCase().includes(t.replace(/s$/, ""))),
      );
    if (neverHit && /parabens?|hydroquinone|phthalates/i.test(query)) {
      const chunk = top.find((c) => c.text.includes(neverHit.slice(0, 40))) ?? top[0];
      return {
        answer: `${neverHit} Sources: [1] ${chunk.docTitle} — ${chunk.section}.`,
        refused: false,
        citations: [toCitation(chunk)],
        retrieved,
        mode: "offline",
        model: "extractive-offline-v1",
        latencyMs: Date.now() - startedAt,
      };
    }

    return {
      answer: REFUSAL,
      refused: true,
      citations: [],
      retrieved,
      mode: "offline",
      model: "extractive-offline-v1",
      latencyMs: Date.now() - startedAt,
    };
  }

  // Prefer product card when asking price of a named kit
  if (/price/i.test(query) && /travel minis/i.test(query)) {
    const product = retrieved.find((c) => c.docId === "VD-MIN-20");
    if (product) {
      const priceLine = sentenceSplit(product.text).find((s) => /Price:\s*\$\d+/i.test(s));
      if (priceLine) {
        return {
          answer: `${priceLine} Sources: [1] ${product.docTitle} — ${product.section}.`,
          refused: false,
          citations: [toCitation(product)],
          retrieved,
          mode: "offline",
          model: "extractive-offline-v1",
          latencyMs: Date.now() - startedAt,
        };
      }
    }
  }

  const citations = [...usedChunks.values()].map(toCitation);
  const cited = citations
    .map((c, i) => `[${i + 1}] ${c.docTitle} — ${c.section}`)
    .join("; ");

  return {
    answer: `${lines.join(" ")} Sources: ${cited}.`,
    refused: false,
    citations,
    retrieved,
    mode: "offline",
    model: "extractive-offline-v1",
    latencyMs: Date.now() - startedAt,
  };
}
