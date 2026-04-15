import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "@renderer/App";
import type { ChatDoneEvent, ChatErrorEvent, ChatTraceEvent, ChatTokenEvent, Settings } from "@shared/types";

const rendererBridge = vi.hoisted(() => {
  const defaultSettings: Settings = {
    language: "zh-CN",
    chatModel: "gemma4:e2b",
    embeddingModel: "bge-m3:latest",
    systemPrompt: "You are FinanceChat.",
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
    contextWindow: 8192,
    memoryEnabled: true,
    knowledgeEnabled: true,
    onboarded: false
  };

  return {
    state: {
      settings: defaultSettings
    },
    callbacks: {
      token: null as ((event: ChatTokenEvent) => void) | null,
      trace: null as ((event: ChatTraceEvent) => void) | null,
      done: null as ((event: ChatDoneEvent) => void) | null,
      error: null as ((event: ChatErrorEvent) => void) | null
    }
  };
});

vi.mock("@renderer/api", () => ({
  api: {
    settings: {
      get: async () => rendererBridge.state.settings,
      update: async (partial: Partial<Settings>) => {
        rendererBridge.state.settings = { ...rendererBridge.state.settings, ...partial };
        return rendererBridge.state.settings;
      }
    },
    ollama: {
      health: async () => ({
        running: true,
        chatModelAvailable: true,
        embeddingModelAvailable: true,
        models: ["gemma4:e2b", "bge-m3:latest"]
      })
    },
    conversations: {
      list: async () => [],
      get: async () => null,
      delete: async () => []
    },
    documents: {
      list: async () => [],
      import: async () => [],
      delete: async () => []
    },
    knowledge: {
      search: async () => []
    },
    chat: {
      send: async () => {
        throw new Error("send not implemented in renderer test");
      },
      stop: async () => undefined,
      onToken: (callback: (event: ChatTokenEvent) => void) => {
        rendererBridge.callbacks.token = callback;
        return () => {
          if (rendererBridge.callbacks.token === callback) {
            rendererBridge.callbacks.token = null;
          }
        };
      },
      onTrace: (callback: (event: ChatTraceEvent) => void) => {
        rendererBridge.callbacks.trace = callback;
        return () => {
          if (rendererBridge.callbacks.trace === callback) {
            rendererBridge.callbacks.trace = null;
          }
        };
      },
      onDone: (callback: (event: ChatDoneEvent) => void) => {
        rendererBridge.callbacks.done = callback;
        return () => {
          if (rendererBridge.callbacks.done === callback) {
            rendererBridge.callbacks.done = null;
          }
        };
      },
      onError: (callback: (event: ChatErrorEvent) => void) => {
        rendererBridge.callbacks.error = callback;
        return () => {
          if (rendererBridge.callbacks.error === callback) {
            rendererBridge.callbacks.error = null;
          }
        };
      }
    }
  }
}));

describe("App renderer", () => {
  beforeEach(() => {
    rendererBridge.state.settings = {
      language: "zh-CN",
      chatModel: "gemma4:e2b",
      embeddingModel: "bge-m3:latest",
      systemPrompt: "You are FinanceChat.",
      temperature: 0.7,
      topP: 0.9,
      topK: 40,
      contextWindow: 8192,
      memoryEnabled: true,
      knowledgeEnabled: true,
      onboarded: false
    };
    rendererBridge.callbacks.token = null;
    rendererBridge.callbacks.trace = null;
    rendererBridge.callbacks.done = null;
    rendererBridge.callbacks.error = null;
  });

  it("renders the bilingual-capable onboarding shell with local model status", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("把私密智能留在你的 Mac 上")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/gemma4:e2b/).length).toBeGreaterThan(0);
    expect(screen.getByText("开始使用")).toBeInTheDocument();
  });

  it("merges live tool trace events into the visible assistant message", async () => {
    rendererBridge.state.settings = {
      ...rendererBridge.state.settings,
      onboarded: true
    };

    render(<App />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText("输入问题，或让知识库参与回答...")).toBeInTheDocument();
    });

    act(() => {
      rendererBridge.callbacks.trace?.({
        requestId: "req-trace",
        conversationId: "conv-1",
        messageId: "assistant-1",
        entry: {
          id: "trace-1",
          step: "tool_call_succeeded",
          toolName: "weather.get_weather",
          round: 1,
          argumentsJson: '{"locationQuery":"Beijing"}',
          resultJson: '{"ok":true}',
          summary: "Beijing: 15.1C",
          createdAt: "2026-04-14T16:00:00.000Z"
        }
      });
    });

    expect(await screen.findByText("Tool Trace")).toBeInTheDocument();
    expect(screen.getAllByText(/weather.get_weather/).length).toBeGreaterThan(0);
    expect(screen.getByText(/"locationQuery":"Beijing"/)).toBeInTheDocument();
    expect(screen.getByText(/Beijing: 15.1C/)).toBeInTheDocument();
  });
});
