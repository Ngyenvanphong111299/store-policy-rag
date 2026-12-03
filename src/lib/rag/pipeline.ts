import { geminiAnswer } from "../llm/gemini";
import { offlineAnswer } from "../llm/offline";
import { retrieve } from "./retrieve";
import type { RagAnswer } from "./types";

export function resolveMode(forceOffline?: boolean): "gemini" | "offline" {
  if (forceOffline) return "offline";
  if (process.env.RAG_MODE === "offline") return "offline";
  if (!process.env.GEMINI_API_KEY) return "offline";
  return "gemini";
}

export async function answerQuestion(
  query: string,
  options?: { forceOffline?: boolean; topK?: number },
): Promise<RagAnswer> {
  const startedAt = Date.now();
  const retrieved = retrieve(query, { topK: options?.topK ?? 6 });
  const mode = resolveMode(options?.forceOffline);

  if (mode === "gemini") {
    try {
      return await geminiAnswer(
        query,
        retrieved,
        startedAt,
        process.env.GEMINI_API_KEY!,
      );
    } catch {
      // Fall back so Vercel/demo never hard-fails without a usable answer path
      const fallback = offlineAnswer(query, retrieved, startedAt);
      return {
        ...fallback,
        answer: `${fallback.answer}\n\n(Note: Gemini request failed; served offline extractive answer.)`,
        model: `offline-fallback-after-gemini-error`,
      };
    }
  }

  return offlineAnswer(query, retrieved, startedAt);
}
