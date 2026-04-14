import { describe, expect, it } from "vitest";
import { cosineSimilarity, rankVectorChunks } from "@main/services/vectorIndex";
import type { VectorChunk } from "@shared/types";

const chunk = (id: string, embedding: number[], text = id): VectorChunk => ({
  id,
  sourceType: "document",
  sourceId: `source-${id}`,
  text,
  embedding,
  metadata: { name: `Doc ${id}` }
});

describe("vector search", () => {
  it("computes cosine similarity safely", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [0, 0])).toBe(0);
  });

  it("returns top-k chunks ordered by relevance", () => {
    const ranked = rankVectorChunks([1, 0], [
      chunk("far", [0, 1]),
      chunk("near", [0.9, 0.1]),
      chunk("exact", [1, 0])
    ], 2);

    expect(ranked.map((item) => item.id)).toEqual(["exact", "near"]);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });
});
