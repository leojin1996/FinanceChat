import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AppStore } from "@main/services/appStore";
import { KnowledgeService } from "@main/services/knowledgeService";
import type { Settings } from "@shared/types";

const settings: Settings = {
  language: "zh-CN",
  chatModel: "gemma4:e2b",
  embeddingModel: "bge-m3:latest",
  systemPrompt: "local",
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  contextWindow: 131072,
  memoryEnabled: true,
  knowledgeEnabled: true,
  onboarded: true
};

describe("KnowledgeService", () => {
  it("imports a document, persists chunks, and retrieves it by vector relevance", async () => {
    const dir = await mkdtemp(join(tmpdir(), "financechat-knowledge-"));
    const sourceFile = join(dir, "launch.md");
    await writeFile(sourceFile, "# Launch\n\nReadiness depends on Ollama health checks.", "utf8");

    const store = new AppStore(join(dir, "data"));
    await store.init();
    const service = new KnowledgeService(store, {
      embed: async (_model, input) => {
        const values = Array.isArray(input) ? input : [input];
        return values.map((value) => (value.includes("Ollama") || value.includes("health") ? [1, 0] : [0, 1]));
      }
    });

    const imported = await service.importDocument(sourceFile, settings);
    const results = await service.search("Ollama health", settings, {
      memoryEnabled: false,
      knowledgeEnabled: true,
      documentLimit: 3,
      memoryLimit: 0
    });

    expect(imported.status).toBe("ready");
    expect(imported.chunkCount).toBe(1);
    expect(results[0]).toMatchObject({
      sourceType: "document",
      sourceId: imported.id
    });
    expect(results[0].text).toContain("Ollama health checks");
  });

  it("indexes conversation memory only when text is present", async () => {
    const dir = await mkdtemp(join(tmpdir(), "financechat-memory-"));
    const store = new AppStore(dir);
    await store.init();
    const service = new KnowledgeService(store, {
      embed: async () => [[0.5, 0.5]]
    });

    await service.indexMemory("conv-1", "Launch notes", "Remember the Luminous UI direction.", settings);
    await service.indexMemory("conv-1", "Empty", "   ", settings);

    const memory = await store.getVectorChunks("memory");
    expect(memory).toHaveLength(1);
    expect(memory[0]).toMatchObject({ sourceType: "memory", sourceId: "conv-1" });
  });

  it("skips embedding work when no memory or document vectors exist", async () => {
    const dir = await mkdtemp(join(tmpdir(), "financechat-empty-search-"));
    const store = new AppStore(dir);
    await store.init();
    const embed = vi.fn(async () => [[0.5, 0.5]]);
    const service = new KnowledgeService(store, { embed });

    const results = await service.search("hello", settings, {
      memoryEnabled: true,
      knowledgeEnabled: true,
      documentLimit: 6,
      memoryLimit: 4
    });

    expect(results).toEqual([]);
    expect(embed).not.toHaveBeenCalled();
  });
});
