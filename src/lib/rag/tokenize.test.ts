import { describe, expect, it } from "vitest";
import { stem, tokenize } from "./tokenize";

describe("tokenize", () => {
  it("lowercases and drops stopwords", () => {
    expect(tokenize("What is the Shipping Policy for returns?")).toEqual(
      expect.arrayContaining(["ship", "policy", "return"]),
    );
  });

  it("stems simple plurals", () => {
    expect(stem("returns")).toBe("return");
    expect(stem("allergies")).toBe("allergy");
  });
});
