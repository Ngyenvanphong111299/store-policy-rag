import { geminiAnswer } from "../llm/gemini";
import { MiniMaxConfigError, minimaxAnswer } from "../llm/minimax";
import { offlineAnswer } from "../llm/offline";
import { retrieve } from "./retrieve";
import type { LlmMode, RagAnswer } from "./types";

export type AnswerOptions = {
  forceOffline?: boolean;
  forceMode?: LlmMode;
  topK?: number;
  /** When true, provider errors propagate (evals). Default: fall back offline for app UX. */
  strict?: boolean;
};

/**
 * Provider selection:
 * - forceOffline / RAG_MODE=offline / LLM_PROVIDER=offline → offline
 * - LLM_PROVIDER=minimax|gemini → that provider (requires key)
 * - unset LLM_PROVIDER: MiniMax if MINIMAX_API_KEY set, else offline
 * Gemini remains optional via LLM_PROVIDER=gemini + GEMINI_API_KEY.
 */
export function resolveMode(forceOffline?: boolean): LlmMode {
  if (forceOffline) return "offline";
  if (process.env.RAG_MODE === "offline") return "offline";

  const explicit = (process.env.LLM_PROVIDER || "").trim().toLowerCase();
  if (explicit === "offline") return "offline";
  if (explicit === "minimax") return "minimax";
  if (explicit === "gemini") return "gemini";

  if (process.env.MINIMAX_API_KEY?.trim()) return "minimax";
  return "offline";
}

export async function answerQuestion(
  query: string,
  options?: AnswerOptions,
): Promise<RagAnswer> {
  const startedAt = Date.now();
  const retrieved = retrieve(query, { topK: options?.topK ?? 6 });
  const mode = options?.forceMode ?? resolveMode(options?.forceOffline);
  const strict = options?.strict === true;

  if (mode === "minimax") {
    try {
      return await minimaxAnswer(query, retrieved, startedAt);
    } catch (err) {
      if (strict || err instanceof MiniMaxConfigError) throw err;
      const fallback = offlineAnswer(query, retrieved, startedAt);
      return {
        ...fallback,
        answer: `${fallback.answer}\n\n(Note: MiniMax request failed; served offline extractive answer.)`,
        model: "offline-fallback-after-minimax-error",
      };
    }
  }

  if (mode === "gemini") {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) {
      if (strict) {
        throw new Error(
          "LLM_PROVIDER=gemini but GEMINI_API_KEY is missing. Set the key or use offline/minimax.",
        );
      }
      return offlineAnswer(query, retrieved, startedAt);
    }
    try {
      return await geminiAnswer(query, retrieved, startedAt, key);
    } catch {
      if (strict) throw new Error("Gemini request failed");
      const fallback = offlineAnswer(query, retrieved, startedAt);
      return {
        ...fallback,
        answer: `${fallback.answer}\n\n(Note: Gemini request failed; served offline extractive answer.)`,
        model: "offline-fallback-after-gemini-error",
      };
    }
  }

  return offlineAnswer(query, retrieved, startedAt);
}
