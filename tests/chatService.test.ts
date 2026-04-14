import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AppStore } from "@main/services/appStore";
import { ChatService } from "@main/services/chatService";
import type { RetrievedSource, WeatherToolArguments } from "@shared/types";

describe("ChatService", () => {
  const createStore = async (): Promise<AppStore> => {
    const root = await mkdtemp(join(tmpdir(), "financechat-chat-"));
    const store = new AppStore(root);
    await store.init();
    return store;
  };

  it("non-weather prompt keeps normal path and indexes memory", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () => '{"tool":"none"}');
    const source: RetrievedSource = {
      id: "doc-1:0",
      sourceType: "document",
      sourceId: "doc-1",
      text: "The launch readiness note says Ollama must be healthy.",
      score: 0.91,
      metadata: { name: "launch.md" }
    };
    const indexMemory = vi.fn(async () => undefined);
    const streamChat = vi.fn(async (input) => {
      input.onToken({ kind: "thinking", token: "Checking local notes" });
      input.onToken({ kind: "content", token: "Ready" });
      input.onToken({ kind: "content", token: "." });
      return {
        content: "Ready.",
        thinking: "Checking local notes"
      };
    });
    const callWeather = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [source],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );
    const tokens: Array<{ kind: "thinking" | "content"; token: string }> = [];

    const result = await service.send(
      {
        requestId: "req-1",
        content: "Check launch readiness",
        memoryEnabled: true,
        knowledgeEnabled: true
      },
      {
        onToken: (event) => tokens.push({ kind: event.kind, token: event.token })
      }
    );

    const saved = await store.getConversation(result.conversationId);
    expect(tokens).toEqual([
      { kind: "thinking", token: "Checking local notes" },
      { kind: "content", token: "Ready" },
      { kind: "content", token: "." }
    ]);
    expect(result.assistantMessage.content).toBe("Ready.");
    expect(result.assistantMessage.thinking).toBe("Checking local notes");
    expect(result.assistantMessage.sources).toEqual([source]);
    expect(saved?.messages).toHaveLength(2);
    expect(saved?.messages[1]?.thinking).toBe("Checking local notes");
    expect(indexMemory).toHaveBeenCalledWith(
      result.conversationId,
      "Check launch readiness",
      expect.stringContaining("Ready."),
      expect.any(Object)
    );
    expect(decisionChatOnce).toHaveBeenCalledTimes(1);
    expect(callWeather).not.toHaveBeenCalled();
  });

  it("weather prompt triggers tool call, two-stage flow, and skips memory indexing", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () =>
      JSON.stringify({
        tool: "weather",
        arguments: {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 3,
          includeLifestyleAdvice: true
        }
      })
    );
    const streamChat = vi.fn(async (input) => {
      input.onToken({ kind: "content", token: "Bring" });
      input.onToken({ kind: "content", token: " an umbrella." });
      return { content: "Bring an umbrella." };
    });
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn(async () => ({
      ok: true as const,
      result: {
        resolvedLocation: {
          city: "Shanghai",
          country: "China",
          latitude: 31.23,
          longitude: 121.47,
          timezone: "Asia/Shanghai",
          source: "user-input" as const
        },
        current: {
          temperatureC: 20,
          weatherCode: 61,
          isDay: true
        },
        forecast: [
          {
            date: "2026-04-14",
            weatherCode: 61,
            tempMinC: 18,
            tempMaxC: 24
          }
        ]
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-2",
      content: "上海今天要带伞吗？",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("Bring an umbrella.");
    expect(decisionChatOnce).toHaveBeenCalledTimes(1);
    expect(callWeather).toHaveBeenCalledWith(
      {
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 3,
        includeLifestyleAdvice: true
      },
      expect.any(AbortSignal)
    );
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("invalid tool decision JSON falls back to normal path safely", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () => "{not-json");
    const streamChat = vi.fn(async () => ({ content: "Fallback normal answer." }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-3",
      content: "hello there",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("Fallback normal answer.");
    expect(callWeather).not.toHaveBeenCalled();
    expect(indexMemory).toHaveBeenCalledTimes(1);
    expect(streamChat).toHaveBeenCalledTimes(1);
  });

  it("rethrows abort when cancelled during tool decision stage", async () => {
    const store = await createStore();
    const streamChat = vi.fn(async () => ({ content: "Should never stream." }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    let decisionStartedResolve: (() => void) | null = null;
    const decisionStarted = new Promise<void>((resolve) => {
      decisionStartedResolve = resolve;
    });
    const decisionChatOnce = vi.fn(
      (input: { signal?: AbortSignal }) =>
        new Promise<string>((resolve, reject) => {
          decisionStartedResolve?.();
          input.signal?.addEventListener(
            "abort",
            () => {
              const error = new Error("Decision aborted");
              error.name = "AbortError";
              reject(error);
            },
            { once: true }
          );
          setTimeout(() => resolve('{"tool":"none"}'), 200);
        })
    );

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const sendPromise = service.send({
      requestId: "req-abort-decision",
      content: "Need weather now",
      memoryEnabled: true,
      knowledgeEnabled: true
    });
    await decisionStarted;
    service.stop("req-abort-decision");

    await expect(sendPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(streamChat).not.toHaveBeenCalled();
    expect(callWeather).not.toHaveBeenCalled();
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("rethrows abort when cancelled during weather tool call stage", async () => {
    const store = await createStore();
    const streamChat = vi.fn(async () => ({ content: "Should never stream." }));
    const indexMemory = vi.fn(async () => undefined);
    let weatherCallStartedResolve: (() => void) | null = null;
    const weatherCallStarted = new Promise<void>((resolve) => {
      weatherCallStartedResolve = resolve;
    });
    const decisionChatOnce = vi.fn(async () =>
      JSON.stringify({
        tool: "weather",
        arguments: {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 2,
          includeLifestyleAdvice: true
        }
      })
    );
    const callWeather = vi.fn(
      (_args: WeatherToolArguments, signal?: AbortSignal): Promise<never> =>
        new Promise((_, reject) => {
          weatherCallStartedResolve?.();
          signal?.addEventListener(
            "abort",
            () => {
              const error = new Error("Weather call aborted");
              error.name = "AbortError";
              reject(error);
            },
            { once: true }
          );
          setTimeout(
            () =>
              reject({
                ok: false,
                error: { code: "unexpected_completion", message: "unexpected completion path" }
              }),
            200
          );
        })
    );

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const sendPromise = service.send({
      requestId: "req-abort-tool",
      content: "Will it rain in Shanghai?",
      memoryEnabled: true,
      knowledgeEnabled: true
    });
    await weatherCallStarted;
    service.stop("req-abort-tool");

    await expect(sendPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(streamChat).not.toHaveBeenCalled();
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("continues final stage when weather tool times out with failure payload", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () =>
      JSON.stringify({
        tool: "weather",
        arguments: {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 3,
          includeLifestyleAdvice: true
        }
      })
    );
    const streamChat = vi.fn(async (input) => {
      expect(input.messages[0]?.content).toContain("Weather tool status: failed.");
      expect(input.messages[0]?.content).toContain("weather_tool_timeout");
      return { content: "Realtime weather is unavailable right now." };
    });
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn(async () => ({
      ok: false as const,
      error: {
        code: "weather_tool_timeout",
        message: "Weather service request timed out."
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-weather-timeout-payload",
      content: "Shanghai weather?",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("Realtime weather is unavailable right now.");
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(callWeather).toHaveBeenCalledTimes(1);
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("creates a conversation, streams tokens, attaches sources, and indexes memory", async () => {
    const root = await mkdtemp(join(tmpdir(), "financechat-chat-"));
    const store = new AppStore(root);
    await store.init();

    const source: RetrievedSource = {
      id: "doc-1:0",
      sourceType: "document",
      sourceId: "doc-1",
      text: "The launch readiness note says Ollama must be healthy.",
      score: 0.91,
      metadata: { name: "launch.md" }
    };
    const indexMemory = vi.fn(async () => undefined);
    const streamChat = vi.fn(async (input) => {
      expect(input.messages[0].content).toContain("launch.md");
      expect(input.options.num_ctx).toBe(2048);
      input.onToken({ kind: "thinking", token: "Checking local notes" });
      input.onToken({ kind: "content", token: "Ready" });
      input.onToken({ kind: "content", token: "." });
      return {
        content: "Ready.",
        thinking: "Checking local notes"
      };
    });

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [source],
        indexMemory
      },
      { chatOnce: async () => '{"tool":"none"}' }
    );
    const tokens: Array<{ kind: "thinking" | "content"; token: string }> = [];

    const result = await service.send(
      {
        requestId: "req-1",
        content: "Check launch readiness",
        memoryEnabled: true,
        knowledgeEnabled: true
      },
      {
        onToken: (event) => tokens.push({ kind: event.kind, token: event.token })
      }
    );

    const saved = await store.getConversation(result.conversationId);
    expect(tokens).toEqual([
      { kind: "thinking", token: "Checking local notes" },
      { kind: "content", token: "Ready" },
      { kind: "content", token: "." }
    ]);
    expect(result.assistantMessage.content).toBe("Ready.");
    expect(result.assistantMessage.thinking).toBe("Checking local notes");
    expect(result.assistantMessage.sources).toEqual([source]);
    expect(saved?.messages).toHaveLength(2);
    expect(saved?.messages[1]?.thinking).toBe("Checking local notes");
    expect(indexMemory).toHaveBeenCalledWith(
      result.conversationId,
      "Check launch readiness",
      expect.stringContaining("Ready."),
      expect.any(Object)
    );
  });
});
