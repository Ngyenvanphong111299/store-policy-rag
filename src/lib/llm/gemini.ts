import { GoogleGenerativeAI } from "@google/generative-ai";
import type { RagAnswer, ScoredChunk } from "../rag/types";
import { buildRagPrompt, parseLlmAnswer } from "./prompt";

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

  const result = await model.generateContent(buildRagPrompt(query, retrieved));
  const text = result.response.text().trim();
  const parsed = parseLlmAnswer(text, retrieved);

  return {
    ...parsed,
    retrieved,
    mode: "gemini",
    model: modelName,
    latencyMs: Date.now() - startedAt,
  };
}
