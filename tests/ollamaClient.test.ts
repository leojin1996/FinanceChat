import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OllamaClient } from "@main/services/ollamaClient";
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

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" }
  });

const startJsonStreamServer = async (delayMs = 0): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> => {
  const server = createServer((request, response) => {
    if (request.url !== "/api/chat" || request.method !== "POST") {
      response.writeHead(404).end();
      return;
    }

    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      const parsed = JSON.parse(body) as { model?: string; stream?: boolean };
      if (parsed.model !== "gemma4:e2b" || parsed.stream !== true) {
        response.writeHead(400).end("unexpected payload");
        return;
      }

      setTimeout(() => {
        response.writeHead(200, { "content-type": "application/x-ndjson" });
        response.write('{"message":{"thinking":"Analyzing prompt"},"done":false}\n');
        response.write('{"message":{"content":"Hello "},"done":false}\n');
        response.write('{"message":{"content":"local"},"done":false}\n');
        response.end('{"done":true}\n');
      }, delayMs);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      })
  };
};

const timeoutFetch = (timeoutMs: number) =>
  vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const timeoutError = new TypeError("fetch failed", {
      cause: Object.assign(new Error("Headers Timeout Error"), {
        code: "UND_ERR_HEADERS_TIMEOUT"
      })
    });

    const { signal: _signal, ...safeInit } = init ?? {};
    const fetchPromise = fetch(input, safeInit);
    const timeoutPromise = new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => {
        reject(timeoutError);
      }, timeoutMs);

      init?.signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(init.signal?.reason ?? new Error("aborted"));
        },
        { once: true }
      );
    });

    return Promise.race([fetchPromise, timeoutPromise]);
  });

describe("OllamaClient", () => {
  const cleanup: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanup.length > 0) {
      const close = cleanup.pop();
      if (close) {
        await close();
      }
    }
  });

  it("reports model availability from /api/tags", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ models: [{ name: "gemma4:e2b" }, { model: "bge-m3:latest" }] })
    );
    const client = new OllamaClient("http://127.0.0.1:11434", fetchImpl);

    await expect(client.health(settings)).resolves.toMatchObject({
      running: true,
      chatModelAvailable: true,
      embeddingModelAvailable: true,
      models: ["gemma4:e2b", "bge-m3:latest"]
    });
  });

  it("streams newline-delimited thinking and content chunks even when fetch would timeout before delayed headers arrive", async () => {
    const server = await startJsonStreamServer(120);
    cleanup.push(server.close);

    const fetchImpl = timeoutFetch(50);
    const client = new OllamaClient(server.baseUrl, fetchImpl);
    const tokens: Array<{ kind: "thinking" | "content"; token: string }> = [];

    await expect(
      client.streamChat({
        model: "gemma4:e2b",
        messages: [{ role: "user", content: "Hi" }],
        options: { temperature: 0.7, top_p: 0.9, top_k: 40, num_ctx: 131072 },
        signal: new AbortController().signal,
        onToken: (token) => tokens.push(token)
      })
    ).resolves.toEqual({
      content: "Hello local",
      thinking: "Analyzing prompt"
    });

    expect(tokens).toEqual([
      { kind: "thinking", token: "Analyzing prompt" },
      { kind: "content", token: "Hello " },
      { kind: "content", token: "local" }
    ]);
  });

  it("sends native tools to /api/chat and parses tool calls", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      const payload = JSON.parse(String(init?.body)) as {
        model: string;
        stream: boolean;
        tools?: Array<{ function?: { name?: string } }>;
      };
      expect(payload.model).toBe("gemma4:e2b");
      expect(payload.stream).toBe(false);
      expect(payload.tools?.[0]?.function?.name).toBe("weather.get_weather");

      return jsonResponse({
        message: {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "weather.get_weather",
                arguments: {
                  locationQuery: "Beijing",
                  useIpLocation: false,
                  days: 3,
                  includeLifestyleAdvice: true
                }
              }
            }
          ]
        }
      });
    });
    const client = new OllamaClient("http://127.0.0.1:11434", fetchImpl);

    await expect(
      client.chatWithTools({
        model: "gemma4:e2b",
        messages: [{ role: "user", content: "北京天气怎么样" }],
        tools: [
          {
            type: "function",
            function: {
              name: "weather.get_weather",
              description: "Get weather",
              parameters: { type: "object", properties: {}, required: [] }
            }
          }
        ],
        options: { temperature: 0, top_p: 0.9, top_k: 40, num_ctx: 2048 }
      })
    ).resolves.toEqual({
      message: {
        role: "assistant",
        content: "",
        toolCalls: [
          {
            type: "function",
            function: {
              index: 0,
              name: "weather.get_weather",
              arguments: {
                locationQuery: "Beijing",
                useIpLocation: false,
                days: 3,
                includeLifestyleAdvice: true
              }
            }
          }
        ]
      }
    });
  });
});
