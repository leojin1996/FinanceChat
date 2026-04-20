import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "@renderer/App";
import type {
  ChatDoneEvent,
  ChatErrorEvent,
  ChatSendRequest,
  ChatSendResult,
  ChatTraceEvent,
  ChatTokenEvent,
  Conversation,
  Message,
  Settings
} from "@shared/types";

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
      settings: defaultSettings,
      conversations: [] as Conversation[],
      lastSendRequest: null as ChatSendRequest | null,
      sendImpl: (async (_request: ChatSendRequest): Promise<ChatSendResult> => {
        throw new Error("send not implemented in renderer test");
      }) as (request: ChatSendRequest) => Promise<ChatSendResult>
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
    window: {
      setTitle: async () => undefined
    },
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
      list: async () => rendererBridge.state.conversations,
      get: async (id: string) => rendererBridge.state.conversations.find((conversation) => conversation.id === id) ?? null,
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
      send: async (request: ChatSendRequest) => {
        rendererBridge.state.lastSendRequest = request;
        return rendererBridge.state.sendImpl(request);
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
    rendererBridge.state.conversations = [];
    rendererBridge.state.lastSendRequest = null;
    rendererBridge.state.sendImpl = async (_request: ChatSendRequest): Promise<ChatSendResult> => {
      throw new Error("send not implemented in renderer test");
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

  it("renders guided starter prompts when the chat is empty after onboarding", async () => {
    rendererBridge.state.settings = {
      ...rendererBridge.state.settings,
      onboarded: true
    };

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("我是您的智能理财助手，专注 A 股市场。")).toBeInTheDocument();
    });
    expect(
      screen.getByText("我可以帮你查看个股信息、分析基本面和财报、梳理行情与消息面，并根据你的目标整理投资思路。")
    ).toBeInTheDocument();
    expect(screen.getByText("你可以直接输入问题，也可以先点下面的示例。")).toBeInTheDocument();
    expect(screen.getByText("行情观察")).toBeInTheDocument();
    expect(screen.getByText("基本面 / 财报")).toBeInTheDocument();
    expect(screen.getByText("消息面 / 资金面")).toBeInTheDocument();
    expect(screen.getByText("策略 / 组合")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "今天大盘怎么看？" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "帮我分析一下贵州茅台的基本面" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "北向资金最近在买什么" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "如果我偏长期持有，怎么配 A 股" })).toBeInTheDocument();
  });

  it("submits a starter prompt through the normal send flow", async () => {
    rendererBridge.state.settings = {
      ...rendererBridge.state.settings,
      onboarded: true
    };

    const prompt = "今天大盘怎么看？";
    const userMessage: Message = {
      id: "user-1",
      role: "user",
      content: prompt,
      createdAt: "2026-04-15T10:00:00.000Z"
    };
    const assistantMessage: Message = {
      id: "assistant-1",
      role: "assistant",
      content: "今天市场整体偏震荡，建议先关注成交量和北向资金变化。",
      createdAt: "2026-04-15T10:00:05.000Z"
    };
    const conversation: Conversation = {
      id: "conv-1",
      title: prompt,
      createdAt: "2026-04-15T10:00:00.000Z",
      updatedAt: "2026-04-15T10:00:05.000Z",
      messages: [userMessage, assistantMessage]
    };

    rendererBridge.state.sendImpl = async (_request: ChatSendRequest): Promise<ChatSendResult> => {
      rendererBridge.state.conversations = [conversation];
      return {
        requestId: "req-1",
        conversationId: conversation.id,
        userMessage,
        assistantMessage
      };
    };

    render(<App />);

    const starterPrompt = await screen.findByRole("button", { name: prompt });
    fireEvent.click(starterPrompt);

    await waitFor(() => {
      expect(rendererBridge.state.lastSendRequest?.content).toBe(prompt);
    });
    expect(await screen.findByText("今天市场整体偏震荡，建议先关注成交量和北向资金变化。")).toBeInTheDocument();
    expect(screen.queryByText("你可以直接输入问题，也可以先点下面的示例。")).not.toBeInTheDocument();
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

    expect(await screen.findByText("工具调用")).toBeInTheDocument();
    expect(screen.getAllByText(/weather.get_weather/).length).toBeGreaterThan(0);
    expect(screen.getByText(/"locationQuery":"Beijing"/)).toBeInTheDocument();
    expect(screen.getByText(/Beijing: 15.1C/)).toBeInTheDocument();
  });
});
