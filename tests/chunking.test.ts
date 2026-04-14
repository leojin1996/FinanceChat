import { describe, expect, it } from "vitest";
import { chunkText } from "@main/services/chunking";

describe("chunkText", () => {
  it("splits text by paragraph while preserving overlap", () => {
    const text = [
      "Alpha paragraph has enough text for the first slice.",
      "Beta paragraph carries the second idea for retrieval.",
      "Gamma paragraph is the final searchable part."
    ].join("\n\n");

    const chunks = chunkText(text, { maxChars: 70, overlapChars: 15 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].text).toContain("Alpha paragraph");
    expect(chunks[1].text.length).toBeLessThanOrEqual(85);
    expect(chunks.map((chunk) => chunk.index)).toEqual([0, 1, 2]);
  });

  it("drops empty text and whitespace-only chunks", () => {
    expect(chunkText(" \n\n\t ")).toEqual([]);
  });
});
