import { GoogleGenerativeAI } from "@google/generative-ai";
import type { Citation, RagAnswer, ScoredChunk } from "../rag/types";

const REFUSAL_MARKER = "I don't know";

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

function buildPrompt(query: string, retrieved: ScoredChunk[]): string {
  const context = retrieved
    .map(
      (c, i) =>
        `[${i + 1}] docId=${c.docId} | title=${c.docTitle} | section=${c.section} | path=${c.sourcePath}\n${c.text}`,
    )
    .join("\n\n---\n\n");

  return `You are the Veyra Dewlight shopper assistant for a FICTIONAL skincare store.
Answer ONLY using the numbered sources below. If the sources do not contain the answer, reply exactly:
"I don't know based on the Veyra Dewlight catalog and policy documents I have."

Rules:
- Be concise (2–5 sentences).
- Cite sources inline like [1], [2] referring to the numbers below.
- Never invent products, prices, policies, or medical advice.
- If asking for medical diagnosis, refuse and suggest a clinician while still sharing relevant on-label cautions from sources if present.

SOURCES:
${context}

QUESTION: ${query}

ANSWER:`;
}

export async function geminiAnswer(
  query: string,
  retrieved: ScoredChunk[],
  startedAt: number,
  apiKey: string,
): Promise<RagAnswer> {
  const modelName = process.env.GEMINI_MODEL || "gemini-2.0-flash";
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: modelName,
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 512,
    },
  });

  const result = await model.generateContent(buildPrompt(query, retrieved));
  const text = result.response.text().trim();
  const refused =
    text.toLowerCase().includes("i don't know") ||
    text.startsWith(REFUSAL_MARKER);

  const citedIdx = new Set<number>();
  for (const m of text.matchAll(/\[(\d+)\]/g)) {
    citedIdx.add(Number(m[1]));
  }

  const citations: Citation[] = [];
  if (!refused) {
    if (citedIdx.size > 0) {
      for (const n of [...citedIdx].sort((a, b) => a - b)) {
        const chunk = retrieved[n - 1];
        if (chunk) citations.push(toCitation(chunk));
      }
    } else {
      // Model forgot brackets — attach top 2 as citations for UI honesty
      for (const chunk of retrieved.slice(0, 2)) {
        citations.push(toCitation(chunk));
      }
    }
  }

  return {
    answer: text,
    refused,
    citations,
    retrieved,
    mode: "gemini",
    model: modelName,
    latencyMs: Date.now() - startedAt,
  };
}
