import { describe, expect, it } from "vitest";
import { retrieve } from "./retrieve";

describe("hybrid retrieve", () => {
  it("finds shipping policy for shipping questions", () => {
    const hits = retrieve("How much is standard US shipping?", { topK: 5 });
    expect(hits.some((h) => h.docId === "shipping")).toBe(true);
  });

  it("finds retinol product for pregnancy/retinol question", () => {
    const hits = retrieve("Can I use Night Reset Retinol while pregnant?", {
      topK: 5,
    });
    const ids = hits.map((h) => h.docId);
    expect(
      ids.includes("VD-RET-05") ||
        ids.includes("ingredients-allergens") ||
        ids.includes("faq"),
    ).toBe(true);
  });

  it("finds product by SKU", () => {
    const hits = retrieve("Tell me about SKU VD-HA-07", { topK: 3 });
    expect(hits[0]?.docId).toBe("VD-HA-07");
  });
});
