import { describe, expect, it } from "vitest";
import { bm25Scores, buildBm25Index } from "./bm25";
import type { Chunk } from "./types";

function chunk(id: string, text: string, tokens: string[]): Chunk {
  return {
    id,
    docId: id,
    docTitle: id,
    section: "s",
    sourcePath: id,
    text,
    tokens,
  };
}

describe("bm25", () => {
  it("ranks the document with matching terms higher", () => {
    const chunks = [
      chunk("a", "shipping times", ["ship", "time"]),
      chunk("b", "retinol serum", ["retinol", "serum"]),
      chunk("c", "return window", ["return", "window"]),
    ];
    const index = buildBm25Index(chunks);
    const scores = bm25Scores(["retinol"], index);
    const best = scores.indexOf(Math.max(...scores));
    expect(best).toBe(1);
  });
});
