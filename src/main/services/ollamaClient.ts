import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { OllamaHealth, Settings } from "../../shared/types";
import type { OllamaChatMessage } from "./prompt";

type FetchLike = typeof fetch;

export interface StreamChatInput {
  model: string;
  messages: OllamaChatMessage[];
  options: {
    temperature: number;
    top_p: number;
    top_k: number;
    num_ctx: number;
  };
  signal: AbortSignal;
  onToken: (token: StreamChatToken) => void;
}

export interface StreamChatToken {
  kind: "content" | "thinking";
  token: string;
}

export interface StreamChatResult {
  content: string;
  thinking?: string;
}

export interface ChatOnceInput {
  model: string;
  messages: OllamaChatMessage[];
  options: {
    temperature: number;
    top_p: number;
    top_k: number;
    num_ctx: number;
  };
  signal?: AbortSignal;
}

export interface OllamaFunctionToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface OllamaToolCall {
  type: "function";
  function: {
    index?: number;
    name: string;
    arguments: unknown;
  };
}

export interface ChatWithToolsInput {
  model: string;
  messages: OllamaChatMessage[];
  tools: OllamaFunctionToolDefinition[];
  options: ChatOnceInput["options"];
  signal?: AbortSignal;
}

export interface ChatWithToolsResult {
  message: {
    role: "assistant";
    content: string;
    thinking?: string;
    toolCalls?: OllamaToolCall[];
  };
}

const createAbortError = (reason?: unknown): Error => {
  if (reason instanceof Error) {
    return reason;
  }

  const error = new Error(reason ? String(reason) : "The operation was aborted.");
  error.name = "AbortError";
  return error;
};

const appendChunkText = (
  chunkText: string,
  state: { buffer: string; content: string; thinking: string },
  onToken: (token: StreamChatToken) => void
): void => {
  state.buffer += chunkText;
  const lines = state.buffer.split("\n");
  state.buffer = lines.pop() ?? "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    const chunk = JSON.parse(trimmed) as { message?: { content?: string; thinking?: string }; error?: string };
    if (chunk.error) {
      throw new Error(chunk.error);
    }

    const thinking = chunk.message?.thinking ?? "";
    if (thinking) {
      state.thinking += thinking;
      onToken({ kind: "thinking", token: thinking });
    }

    const content = chunk.message?.content ?? "";
    if (content) {
      state.content += content;
      onToken({ kind: "content", token: content });
    }
  }
};

export class OllamaClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(baseUrl = "http://127.0.0.1:11434", fetchImpl: FetchLike = fetch) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetchImpl = fetchImpl;
  }

  async health(settings: Pick<Settings, "chatModel" | "embeddingModel">): Promise<OllamaHealth> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/tags`);
      if (!response.ok) {
        throw new Error(`Ollama returned ${response.status}`);
      }

      const body = (await response.json()) as { models?: Array<{ name?: string; model?: string }> };
      const models = (body.models ?? [])
        .map((model) => model.name ?? model.model)
        .filter((model): model is string => Boolean(model));

      return {
        running: true,
        chatModelAvailable: models.includes(settings.chatModel),
        embeddingModelAvailable: models.includes(settings.embeddingModel),
        models
      };
    } catch (error) {
      return {
        running: false,
        chatModelAvailable: false,
        embeddingModelAvailable: false,
        models: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async embed(model: string, input: string | string[]): Promise<number[][]> {
    const response = await this.fetchImpl(`${this.baseUrl}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, input })
    });

    if (!response.ok) {
      throw new Error(`Ollama embedding failed: ${response.status} ${await response.text()}`);
    }

    const body = (await response.json()) as { embeddings?: number[][]; embedding?: number[] };
    if (Array.isArray(body.embeddings)) {
      return body.embeddings;
    }
    if (Array.isArray(body.embedding)) {
      return [body.embedding];
    }
    throw new Error("Ollama embedding response did not include embeddings.");
  }

  async chatOnce(input: ChatOnceInput): Promise<string> {
    const url = new URL(`${this.baseUrl}/api/chat`);
    const requestBody = JSON.stringify({
      model: input.model,
      messages: input.messages,
      options: input.options,
      stream: false
    });

    const response = await this.fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: requestBody,
      signal: input.signal
    });

    if (!response.ok) {
      throw new Error(`Ollama chat failed: ${response.status} ${await response.text()}`);
    }

    const body = (await response.json()) as { message?: { content?: string; thinking?: string }; error?: string };
    if (body.error) {
      throw new Error(body.error);
    }

    const content = body.message?.content ?? "";
    const thinking = body.message?.thinking ?? "";
    return `${thinking}${content}`.trim();
  }

  async chatWithTools(input: ChatWithToolsInput): Promise<ChatWithToolsResult> {
    const url = new URL(`${this.baseUrl}/api/chat`);
    const requestBody = JSON.stringify({
      model: input.model,
      messages: input.messages,
      tools: input.tools,
      options: input.options,
      stream: false
    });

    const response = await this.fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: requestBody,
      signal: input.signal
    });

    if (!response.ok) {
      throw new Error(`Ollama chat failed: ${response.status} ${await response.text()}`);
    }

    const body = (await response.json()) as {
      message?: {
        role?: "assistant";
        content?: string;
        thinking?: string;
        tool_calls?: Array<{
          type?: "function";
          function?: {
            index?: number;
            name?: string;
            arguments?: Record<string, unknown>;
          };
        }>;
      };
      error?: string;
    };
    if (body.error) {
      throw new Error(body.error);
    }

    const toolCalls: OllamaToolCall[] = [];
    for (const call of body.message?.tool_calls ?? []) {
      const name = call.function?.name;
      if (typeof name !== "string" || name.length === 0) {
        continue;
      }

      toolCalls.push({
        type: "function",
        function: {
          index: call.function?.index,
          name,
          arguments: call.function?.arguments ?? {}
        }
      });
    }

    return {
      message: {
        role: "assistant",
        content: body.message?.content ?? "",
        thinking: body.message?.thinking ?? undefined,
        toolCalls
      }
    };
  }

  async streamChat(input: StreamChatInput): Promise<StreamChatResult> {
    const url = new URL(`${this.baseUrl}/api/chat`);
    const requestBody = JSON.stringify({
      model: input.model,
      messages: input.messages,
      options: input.options,
      stream: true
    });

    return new Promise<StreamChatResult>((resolve, reject) => {
      const requestImpl = url.protocol === "https:" ? httpsRequest : httpRequest;
      const request = requestImpl(
        url,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(requestBody)
          }
        },
        (response) => {
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            let errorBody = "";
            response.setEncoding("utf8");
            response.on("data", (chunk) => {
              errorBody += chunk;
            });
            response.on("end", () => {
              settle(
                reject,
                new Error(`Ollama chat failed: ${status}${errorBody ? ` ${errorBody}` : ""}`)
              );
            });
            response.on("error", (error) => {
              settle(reject, error);
            });
            return;
          }

          response.setEncoding("utf8");
          const state = { buffer: "", content: "", thinking: "" };

          response.on("data", (chunk: string) => {
            try {
              appendChunkText(chunk, state, input.onToken);
            } catch (error) {
              request.destroy(error instanceof Error ? error : new Error(String(error)));
            }
          });
          response.on("end", () => {
            try {
              appendChunkText("\n", state, input.onToken);
              settle(resolve, {
                content: state.content,
                thinking: state.thinking || undefined
              });
            } catch (error) {
              settle(reject, error instanceof Error ? error : new Error(String(error)));
            }
          });
          response.on("error", (error) => {
            settle(reject, error);
          });
        }
      );

      let settled = false;
      const cleanup = () => {
        input.signal.removeEventListener("abort", onAbort);
      };
      const settle = <T>(fn: (value: T) => void, value: T): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        fn(value);
      };
      const onAbort = () => {
        const error = createAbortError(input.signal.reason);
        request.destroy(error);
        settle(reject, error);
      };

      if (input.signal.aborted) {
        onAbort();
        return;
      }

      input.signal.addEventListener("abort", onAbort, { once: true });
      request.on("error", (error) => {
        settle(reject, error);
      });
      request.write(requestBody);
      request.end();
    });
  }
}
