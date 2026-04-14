import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, normalizeSettings } from "@shared/settings";

describe("settings defaults and validation", () => {
  it("uses gemma4:e2b and bge-m3 as local defaults", () => {
    expect(DEFAULT_SETTINGS.chatModel).toBe("gemma4:e2b");
    expect(DEFAULT_SETTINGS.embeddingModel).toBe("bge-m3:latest");
    expect(DEFAULT_SETTINGS.language).toBe("zh-CN");
  });

  it("clamps unsafe model parameters and preserves toggles", () => {
    const normalized = normalizeSettings({
      language: "en-US",
      temperature: 4,
      topP: -2,
      topK: 0,
      contextWindow: 999999,
      memoryEnabled: false,
      knowledgeEnabled: true
    });

    expect(normalized.temperature).toBe(2);
    expect(normalized.topP).toBe(0.01);
    expect(normalized.topK).toBe(1);
    expect(normalized.contextWindow).toBe(131072);
    expect(normalized.memoryEnabled).toBe(false);
    expect(normalized.knowledgeEnabled).toBe(true);
  });
});
