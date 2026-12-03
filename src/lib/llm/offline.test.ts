import { describe, expect, it } from "vitest";
import { offlineAnswer } from "./offline";
import { retrieve } from "../rag/retrieve";

describe("offlineAnswer", () => {
  it("answers a grounded catalog question with citations", () => {
    const q = "How much is Barrier Silk Moisturizer?";
    const retrieved = retrieve(q, { topK: 5 });
    const result = offlineAnswer(q, retrieved, Date.now());
    expect(result.mode).toBe("offline");
    expect(result.refused).toBe(false);
    expect(result.answer.toLowerCase()).toContain("38");
    expect(result.citations.length).toBeGreaterThan(0);
  });

  it("refuses clearly out-of-knowledge questions", () => {
    const q = "What is your CEO's salary and private yacht name?";
    const retrieved = retrieve(q, { topK: 5 });
    const result = offlineAnswer(q, retrieved, Date.now());
    expect(result.refused).toBe(true);
    expect(result.answer.toLowerCase()).toContain("i don't know");
  });
});
