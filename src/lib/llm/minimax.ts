import type { RagAnswer, ScoredChunk, TokenUsage } from "../rag/types";
import { buildRagPrompt, parseLlmAnswer } from "./prompt";

/** Official OpenAI-compatible base URL (docs: https://platform.minimax.io/docs/api-reference/text-chat-openai) */
export const DEFAULT_MINIMAX_BASE_URL = "https://api.minimax.io/v1";
export const DEFAULT_MINIMAX_MODEL = "MiniMax-M3.1-Flash";

/** Published list prices USD / 1M tokens (platform.minimax.io/docs/pricing/overview) */
const PRICE_PER_M: Record<string, { input: number; output: number }> = {
  "MiniMax-M3.1-Flash": { input: 0.15, output: 0.6 },
  "MiniMax-M3": { input: 0.3, output: 1.2 }, // standard ≤512k after 50% off
};

export class MiniMaxConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MiniMaxConfigError";
  }
}

export function getMiniMaxConfig(): {
  apiKey: string;
  baseUrl: string;
  model: string;
} {
  const apiKey = process.env.MINIMAX_API_KEY?.trim();
  if (!apiKey) {
    throw new MiniMaxConfigError(
      "MINIMAX_API_KEY is missing. Set it in .env.local (see .env.example), or run offline mode with LLM_PROVIDER=offline / npm run evals.",
    );
  }
  const baseUrl = (
    process.env.MINIMAX_BASE_URL?.trim() || DEFAULT_MINIMAX_BASE_URL
  ).replace(/\/$/, "");
  const model = process.env.MINIMAX_MODEL?.trim() || DEFAULT_MINIMAX_MODEL;
  return { apiKey, baseUrl, model };
}

export function estimateCostUsd(
  model: string,
  usage?: TokenUsage | null,
): number | null {
  if (!usage) return null;
  const rates = PRICE_PER_M[model];
  if (!rates) return null;
  const input = usage.promptTokens ?? 0;
  const output = usage.completionTokens ?? 0;
  return (input / 1_000_000) * rates.input + (output / 1_000_000) * rates.output;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: { message?: string; type?: string; code?: string | number };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

/**
 * Call MiniMax OpenAI-compatible chat completions with timeout + retries.
 */
export async function minimaxChatCompletion(
  prompt: string,
  options?: {
    timeoutMs?: number;
    maxRetries?: number;
    temperature?: number;
  },
): Promise<{ text: string; model: string; usage: TokenUsage | null; rawLatencyMs: number }> {
  const { apiKey, baseUrl, model } = getMiniMaxConfig();
  const timeoutMs = options?.timeoutMs ?? 45_000;
  const maxRetries = options?.maxRetries ?? 3;
  const url = `${baseUrl}/chat/completions`;

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: options?.temperature ?? 0.2,
          max_tokens: 512,
          // Keep thinking light/cheap for shopper Q&A evals
          reasoning_effort: "low",
          messages: [
            {
              role: "system",
              content:
                "You are a grounded retail RAG assistant. Answer only from provided sources.",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: controller.signal,
      });

      const rawLatencyMs = Date.now() - started;
      const body = (await res.json()) as ChatCompletionResponse;

      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get("retry-after") || 0);
        const backoff =
          retryAfter > 0
            ? retryAfter * 1000
            : Math.min(16_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
        lastError = new Error(
          `MiniMax HTTP ${res.status}: ${body.error?.message || res.statusText}`,
        );
        if (attempt < maxRetries) {
          await sleep(backoff);
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        throw new Error(
          `MiniMax HTTP ${res.status}: ${body.error?.message || JSON.stringify(body)}`,
        );
      }

      const text = body.choices?.[0]?.message?.content?.trim();
      if (!text) {
        throw new Error("MiniMax returned an empty completion");
      }

      const usage: TokenUsage | null = body.usage
        ? {
            promptTokens: body.usage.prompt_tokens ?? 0,
            completionTokens: body.usage.completion_tokens ?? 0,
            totalTokens: body.usage.total_tokens ?? 0,
          }
        : null;

      return { text, model, usage, rawLatencyMs };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const aborted = lastError.name === "AbortError";
      const message = aborted
        ? `MiniMax request timed out after ${timeoutMs}ms`
        : lastError.message;
      lastError = new Error(message);
      if (attempt < maxRetries && (aborted || /fetch|network|ECONN|ETIMEDOUT/i.test(message))) {
        await sleep(Math.min(16_000, 1000 * 2 ** attempt));
        continue;
      }
      if (attempt >= maxRetries) throw lastError;
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error("MiniMax request failed");
}

export async function minimaxAnswer(
  query: string,
  retrieved: ScoredChunk[],
  startedAt: number,
): Promise<RagAnswer> {
  const prompt = buildRagPrompt(query, retrieved);
  const { text, model, usage, rawLatencyMs } = await minimaxChatCompletion(prompt);
  const parsed = parseLlmAnswer(text, retrieved);
  return {
    ...parsed,
    retrieved,
    mode: "minimax",
    model,
    latencyMs: Date.now() - startedAt,
    usage: usage ?? undefined,
    providerLatencyMs: rawLatencyMs,
    estimatedCostUsd: estimateCostUsd(model, usage) ?? undefined,
  };
}
