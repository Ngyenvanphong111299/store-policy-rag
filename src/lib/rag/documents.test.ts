import { describe, expect, it } from "vitest";
import { loadAllChunks } from "./documents";

describe("loadAllChunks", () => {
  it("assigns unique chunk ids across products and policy sections", () => {
    const chunks = loadAllChunks();
    const ids = chunks.map((c) => c.id);
    expect(ids.length).toBeGreaterThan(40);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
