import { describe, expect, it } from "vitest";
import { buildChatMessages, buildToolLoopMessages } from "@main/services/prompt";
import type { Message, RetrievedSource, Settings } from "@shared/types";

const settings: Settings = {
  language: "zh-CN",
  chatModel: "gemma4:e2b",
  embeddingModel: "bge-m3:latest",
  systemPrompt: "你是一个本地助手。",
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  contextWindow: 131072,
  memoryEnabled: true,
  knowledgeEnabled: true,
  onboarded: true
};

const userMessage = (content: string): Message => ({
  id: "m1",
  role: "user",
  content,
  createdAt: "2026-04-14T08:00:00.000Z"
});

describe("buildChatMessages", () => {
  it("adds language, local context, and recent messages without exceeding context budget", () => {
    const sources: RetrievedSource[] = [
      {
        id: "s1",
        sourceType: "document",
        sourceId: "doc1",
        text: "Quarterly planning notes mention launch readiness.",
        score: 0.92,
        metadata: { name: "planning.md" }
      }
    ];

    const messages = buildChatMessages({
      settings,
      recentMessages: [userMessage("Summarize launch risk")],
      retrievedSources: sources,
      maxContextChars: 160
    });

    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("你是一个本地助手。");
    expect(messages[0].content).toContain("Reply in zh-CN");
    expect(messages[0].content).toContain("planning.md");
    expect(messages.at(-1)?.content).toBe("Summarize launch risk");
  });

  it("adds direct-answer instructions for tool-backed follow-up turns", () => {
    const messages = buildToolLoopMessages({
      settings,
      recentMessages: [userMessage("帮我分析一下贵州茅台的基本面")],
      retrievedSources: []
    });

    expect(messages[0].content).toContain("After receiving a tool result, answer the user's original request directly.");
    expect(messages[0].content).toContain("Do not reply with generic follow-up questions");
  });
});
