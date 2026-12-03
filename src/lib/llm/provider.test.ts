import { afterEach, describe, expect, it } from "vitest";
import { resolveMode } from "../rag/pipeline";

const KEYS = [
  "LLM_PROVIDER",
  "RAG_MODE",
  "MINIMAX_API_KEY",
  "GEMINI_API_KEY",
] as const;

const snapshot: Record<string, string | undefined> = {};

afterEach(() => {
  for (const k of KEYS) {
    if (snapshot[k] === undefined) delete process.env[k];
    else process.env[k] = snapshot[k];
  }
});

function setEnv(partial: Partial<Record<(typeof KEYS)[number], string | undefined>>) {
  for (const k of KEYS) {
    if (!(k in snapshot)) snapshot[k] = process.env[k];
  }
  for (const [k, v] of Object.entries(partial)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

describe("resolveMode", () => {
  it("defaults to offline without keys", () => {
    setEnv({
      LLM_PROVIDER: undefined,
      RAG_MODE: undefined,
      MINIMAX_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
    });
    expect(resolveMode()).toBe("offline");
  });

  it("selects minimax when key is present and provider unset", () => {
    setEnv({
      LLM_PROVIDER: undefined,
      RAG_MODE: undefined,
      MINIMAX_API_KEY: "test-key",
      GEMINI_API_KEY: undefined,
    });
    expect(resolveMode()).toBe("minimax");
  });

  it("honors explicit gemini provider", () => {
    setEnv({
      LLM_PROVIDER: "gemini",
      RAG_MODE: undefined,
      MINIMAX_API_KEY: "test-key",
      GEMINI_API_KEY: "g",
    });
    expect(resolveMode()).toBe("gemini");
  });

  it("forceOffline wins", () => {
    setEnv({
      LLM_PROVIDER: "minimax",
      MINIMAX_API_KEY: "test-key",
    });
    expect(resolveMode(true)).toBe("offline");
  });
});
