import { randomUUID } from "node:crypto";
import {
  buildChatMessages,
  buildToolDecisionMessages,
  buildToolLoopMessages,
  buildWeatherFinalMessages,
  type OllamaChatMessage
} from "./prompt";
import { inferWeatherToolDecision, parseToolDecisionJson } from "./toolDecision";
import { createToolRegistry, type ToolRegistry } from "./toolRegistry";
import type { AppStore } from "./appStore";
import type {
  AkshareToolArguments,
  AkshareToolResponse,
  FundamentalAnalyzerToolArguments,
  FundamentalAnalyzerToolResponse,
  NewsAggregatorToolArguments,
  NewsAggregatorToolResponse,
  WebSearchToolArguments,
  WebSearchToolResponse,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatSendRequest,
  ChatSendResult,
  ChatTraceEvent,
  ChatTokenEvent,
  Conversation,
  Message,
  RetrievedSource,
  Settings,
  ToolTraceEntry,
  WeatherToolArguments,
  WeatherToolResponse
} from "../../shared/types";
import type { ChatOnceInput, ChatWithToolsInput, ChatWithToolsResult, StreamChatInput, StreamChatResult } from "./ollamaClient";

export interface ChatStreamClient {
  streamChat(input: StreamChatInput): Promise<StreamChatResult>;
}

export interface ChatDecisionClient {
  chatOnce(input: ChatOnceInput): Promise<string>;
  chatWithTools?(input: ChatWithToolsInput): Promise<ChatWithToolsResult>;
}

export interface ChatKnowledgeClient {
  search(
    query: string,
    settings: Settings,
    options: { memoryEnabled: boolean; knowledgeEnabled: boolean; documentLimit: number; memoryLimit: number }
  ): Promise<RetrievedSource[]>;
  indexMemory(conversationId: string, title: string, text: string, settings: Settings): Promise<void>;
}

export interface ChatServiceEvents {
  onToken?: (event: ChatTokenEvent) => void;
  onDone?: (event: ChatDoneEvent) => void;
  onError?: (event: ChatErrorEvent) => void;
  onTrace?: (event: ChatTraceEvent) => void;
}

export interface ChatWeatherToolsClient {
  callWeather(argumentsInput: WeatherToolArguments, signal?: AbortSignal): Promise<WeatherToolResponse>;
}

export interface ChatAkshareToolsClient {
  callAkshare(argumentsInput: AkshareToolArguments, signal?: AbortSignal): Promise<AkshareToolResponse>;
}

export interface ChatFundamentalAnalyzerToolsClient {
  callFundamentalAnalyzer(
    argumentsInput: FundamentalAnalyzerToolArguments,
    signal?: AbortSignal
  ): Promise<FundamentalAnalyzerToolResponse>;
}

export interface ChatNewsAggregatorToolsClient {
  callNewsAggregator(
    argumentsInput: NewsAggregatorToolArguments,
    signal?: AbortSignal
  ): Promise<NewsAggregatorToolResponse>;
}

export interface ChatWebSearchToolsClient {
  callWebSearch(argumentsInput: WebSearchToolArguments, signal?: AbortSignal): Promise<WebSearchToolResponse>;
}

const nowIso = (): string => new Date().toISOString();
const isAbortError = (error: unknown): boolean =>
  (error instanceof Error && error.name === "AbortError") ||
  (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError");

const previewUserMessage = (content: string): string => {
  const compact = content.replace(/\s+/g, " ").trim();
  return compact.length > 80 ? `${compact.slice(0, 80)}...` : compact;
};

export const resolveContextWindow = (
  configuredWindow: number,
  messages: Array<{ content: string }>,
  minimumWindow = 2048
): number => {
  const totalChars = messages.reduce((count, message) => count + message.content.length, 0);
  const estimatedTokens = Math.ceil(totalChars / 4);
  const requestedWindow = Math.ceil(Math.max(minimumWindow, estimatedTokens * 4) / minimumWindow) * minimumWindow;
  return Math.min(configuredWindow, requestedWindow);
};

export const createConversationTitle = (content: string): string => {
  const clean = content.replace(/\s+/g, " ").trim();
  if (!clean) {
    return "New conversation";
  }
  return clean.length > 36 ? `${clean.slice(0, 36)}...` : clean;
};

export class ChatService {
  private readonly store: AppStore;
  private readonly streamClient: ChatStreamClient;
  private readonly decisionClient: ChatDecisionClient;
  private readonly knowledgeClient: ChatKnowledgeClient;
  private readonly weatherToolsClient?: ChatWeatherToolsClient;
  private readonly akshareToolsClient?: ChatAkshareToolsClient;
  private readonly fundamentalAnalyzerToolsClient?: ChatFundamentalAnalyzerToolsClient;
  private readonly newsAggregatorToolsClient?: ChatNewsAggregatorToolsClient;
  private readonly toolRegistry: ToolRegistry | null;
  private readonly abortControllers = new Map<string, AbortController>();

  constructor(
    store: AppStore,
    streamClient: ChatStreamClient,
    knowledgeClient: ChatKnowledgeClient,
    decisionClient?: ChatDecisionClient,
    weatherToolsClient?: ChatWeatherToolsClient,
    akshareToolsClient?: ChatAkshareToolsClient,
    fundamentalAnalyzerToolsClient?: ChatFundamentalAnalyzerToolsClient,
    newsAggregatorToolsClient?: ChatNewsAggregatorToolsClient,
    webSearchToolsClient?: ChatWebSearchToolsClient
  ) {
    this.store = store;
    this.streamClient = streamClient;
    this.decisionClient = decisionClient ?? {
      chatOnce: async () => '{"tool":"none"}'
    };
    this.knowledgeClient = knowledgeClient;
    this.weatherToolsClient = weatherToolsClient;
    this.akshareToolsClient = akshareToolsClient;
    this.fundamentalAnalyzerToolsClient = fundamentalAnalyzerToolsClient;
    this.newsAggregatorToolsClient = newsAggregatorToolsClient;
    this.toolRegistry =
      weatherToolsClient ||
      akshareToolsClient ||
      fundamentalAnalyzerToolsClient ||
      newsAggregatorToolsClient ||
      webSearchToolsClient
        ? createToolRegistry({
            weather: weatherToolsClient,
            akshare: akshareToolsClient,
            fundamentalAnalyzer: fundamentalAnalyzerToolsClient,
            newsAggregator: newsAggregatorToolsClient,
            webSearch: webSearchToolsClient
          })
        : null;
  }

  private async runNativeToolLoop(input: {
    settings: Settings;
    userMessage: Message;
    recentMessages: Message[];
    retrievedSources: RetrievedSource[];
    heuristicWeatherDecision: ReturnType<typeof inferWeatherToolDecision>;
    abortSignal: AbortSignal;
    pushTrace: (entry: Omit<ToolTraceEntry, "id" | "createdAt">) => void;
  }): Promise<{ content: string; thinking?: string; usedTools: boolean }> {
    if (!this.toolRegistry || !this.decisionClient.chatWithTools) {
      throw new Error("Native tool loop is unavailable.");
    }

    const loopMessages: OllamaChatMessage[] = buildToolLoopMessages({
      settings: input.settings,
      recentMessages: input.recentMessages,
      retrievedSources: input.retrievedSources
    });
    const tools = this.toolRegistry.listDefinitions();
    let usedTools = false;

    for (let round = 1; round <= 4; round += 1) {
      const response = await this.decisionClient.chatWithTools({
        model: input.settings.chatModel,
        messages: loopMessages,
        tools,
        options: {
          temperature: 0,
          top_p: input.settings.topP,
          top_k: input.settings.topK,
          num_ctx: resolveContextWindow(input.settings.contextWindow, [{ content: input.userMessage.content }])
        },
        signal: input.abortSignal
      });

      let toolCalls = response.message.toolCalls ?? [];
      const assistantThinking = response.message.thinking;
      const assistantContent = response.message.content;

      if (toolCalls.length === 0 && round === 1 && input.heuristicWeatherDecision) {
        toolCalls = [
          {
            type: "function",
            function: {
              name: "weather.get_weather",
              arguments: input.heuristicWeatherDecision.arguments
            }
          }
        ];
        console.warn("[chat-service] native tool loop used heuristic first call", {
          preview: previewUserMessage(input.userMessage.content),
          inferredLocation: input.heuristicWeatherDecision.arguments.locationQuery || "ip"
        });
      }

      if (toolCalls.length === 0) {
        input.pushTrace({
          step: "agent_loop_completed",
          round,
          summary: "Model returned a final answer without requesting more tools."
        });
        return {
          content: assistantContent,
          thinking: assistantThinking,
          usedTools
        };
      }

      usedTools = true;

      for (const call of toolCalls) {
        input.pushTrace({
          step: "model_tool_call_requested",
          round,
          toolName: call.function.name,
          callId: call.function.index !== undefined ? String(call.function.index) : undefined,
          argumentsJson: JSON.stringify(call.function.arguments)
        });
      }

      loopMessages.push({
        role: "assistant",
        content: assistantContent,
        ...(assistantThinking ? { thinking: assistantThinking } : {}),
        tool_calls: toolCalls.map((call) => ({
          type: "function",
          function: {
            index: call.function.index,
            name: call.function.name,
            arguments: call.function.arguments
          }
        }))
      });

      for (const call of toolCalls) {
        try {
          input.pushTrace({
            step: "tool_call_started",
            round,
            toolName: call.function.name,
            callId: call.function.index !== undefined ? String(call.function.index) : undefined,
            argumentsJson: JSON.stringify(call.function.arguments)
          });
          const execution = await this.toolRegistry.execute(call.function.name, call.function.arguments, input.abortSignal);
          console.info("[chat-service] native tool executed", {
            preview: previewUserMessage(input.userMessage.content),
            toolName: execution.toolName,
            summary: execution.summary,
            round
          });
          input.pushTrace({
            step: "tool_call_succeeded",
            round,
            toolName: execution.toolName,
            callId: call.function.index !== undefined ? String(call.function.index) : undefined,
            argumentsJson: JSON.stringify(execution.args),
            resultJson: JSON.stringify(execution.result),
            summary: execution.summary
          });
          loopMessages.push({
            role: "tool",
            tool_name: execution.toolName,
            content: JSON.stringify(execution.result)
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn("[chat-service] native tool execution failed", {
            preview: previewUserMessage(input.userMessage.content),
            toolName: call.function.name,
            error: message,
            round
          });
          input.pushTrace({
            step: "tool_call_failed",
            round,
            toolName: call.function.name,
            callId: call.function.index !== undefined ? String(call.function.index) : undefined,
            argumentsJson: JSON.stringify(call.function.arguments),
            error: message
          });
          loopMessages.push({
            role: "tool",
            tool_name: call.function.name,
            content: JSON.stringify({
              ok: false,
              error: {
                code: "tool_execution_failed",
                message
              }
            })
          });
        }
      }
    }

    console.warn("[chat-service] native tool loop exhausted", {
      preview: previewUserMessage(input.userMessage.content)
    });
    input.pushTrace({
      step: "agent_loop_completed",
      round: 4,
      error: "Tool loop limit reached before the assistant produced a final answer."
    });
    return {
      content: "Tool loop limit reached before the assistant produced a final answer.",
      usedTools
    };
  }

  stop(requestId: string): void {
    this.abortControllers.get(requestId)?.abort();
    this.abortControllers.delete(requestId);
  }

  async send(request: ChatSendRequest, events: ChatServiceEvents = {}): Promise<ChatSendResult> {
    const settings = await this.store.getSettings();
    const createdAt = nowIso();
    const heuristicWeatherDecision = inferWeatherToolDecision(request.content);
    const likelyWeatherQuery = heuristicWeatherDecision !== null;
    const existing = request.conversationId ? await this.store.getConversation(request.conversationId) : null;
    const conversation: Conversation =
      existing ?? {
        id: request.conversationId ?? randomUUID(),
        title: createConversationTitle(request.content),
        createdAt,
        updatedAt: createdAt,
        messages: []
      };

    const userMessage: Message = {
      id: randomUUID(),
      role: "user",
      content: request.content,
      createdAt
    };

    const retrievedSources = await this.knowledgeClient.search(request.content, settings, {
      memoryEnabled: request.memoryEnabled && !likelyWeatherQuery,
      knowledgeEnabled: request.knowledgeEnabled,
      documentLimit: 6,
      memoryLimit: 4
    });

    const assistantMessage: Message = {
      id: randomUUID(),
      role: "assistant",
      content: "",
      sources: retrievedSources,
      createdAt: nowIso()
    };

    conversation.messages = [...conversation.messages, userMessage, assistantMessage];
    conversation.updatedAt = assistantMessage.createdAt;
    await this.store.saveConversation(conversation);

    const abortController = new AbortController();
    this.abortControllers.set(request.requestId, abortController);

    try {
      const recentMessages = conversation.messages.filter((message) => message.id !== assistantMessage.id);
      const pushTrace = (entry: Omit<ToolTraceEntry, "id" | "createdAt">): void => {
        const fullEntry: ToolTraceEntry = {
          id: randomUUID(),
          createdAt: nowIso(),
          ...entry
        };
        assistantMessage.toolTrace = [...(assistantMessage.toolTrace ?? []), fullEntry];
        events.onTrace?.({
          requestId: request.requestId,
          conversationId: conversation.id,
          messageId: assistantMessage.id,
          entry: fullEntry
        });
      };
      if (this.toolRegistry && this.decisionClient.chatWithTools) {
        const loopResult = await this.runNativeToolLoop({
          settings,
          userMessage,
          recentMessages,
          retrievedSources,
          heuristicWeatherDecision,
          abortSignal: abortController.signal,
          pushTrace
        });
        assistantMessage.content = loopResult.content;
        assistantMessage.thinking = loopResult.thinking;
        conversation.updatedAt = nowIso();
        await this.store.saveConversation(conversation);
        if (!loopResult.usedTools && !likelyWeatherQuery) {
          await this.knowledgeClient.indexMemory(
            conversation.id,
            conversation.title,
            `User: ${userMessage.content}\nAssistant: ${assistantMessage.content}`,
            settings
          );
        }
        events.onDone?.({
          requestId: request.requestId,
          conversationId: conversation.id,
          message: assistantMessage
        });

        return {
          requestId: request.requestId,
          conversationId: conversation.id,
          userMessage,
          assistantMessage
        };
      }

      let weatherToolAttempted = false;
      let weatherPayload: WeatherToolResponse | null = null;
      let decision = heuristicWeatherDecision;
      try {
        const decisionRaw = await this.decisionClient.chatOnce({
          model: settings.chatModel,
          messages: buildToolDecisionMessages({
            settings,
            userMessage: userMessage.content
          }),
          options: {
            temperature: 0,
            top_p: settings.topP,
            top_k: settings.topK,
            num_ctx: resolveContextWindow(settings.contextWindow, [{ content: userMessage.content }])
          },
          signal: abortController.signal
        });
        const parsedDecision = parseToolDecisionJson(decisionRaw);
        if (parsedDecision) {
          decision = parsedDecision.tool === "weather" ? parsedDecision : decision;
        }
        console.info("[chat-service] tool decision evaluated", {
          preview: previewUserMessage(userMessage.content),
          modelTool: parsedDecision?.tool ?? "invalid",
          usedTool: decision?.tool ?? "none",
          usedHeuristicFallback: Boolean(heuristicWeatherDecision && parsedDecision?.tool !== "weather")
        });
        if (heuristicWeatherDecision && parsedDecision?.tool !== "weather") {
          console.warn("[chat-service] using heuristic weather fallback", {
            preview: previewUserMessage(userMessage.content),
            modelTool: parsedDecision?.tool ?? "invalid",
            inferredLocation: heuristicWeatherDecision.arguments.locationQuery || "ip"
          });
        }
        if (decision?.tool === "weather") {
          weatherToolAttempted = true;
          if (this.weatherToolsClient) {
            weatherPayload = await this.weatherToolsClient.callWeather(decision.arguments, abortController.signal);
            console.info("[chat-service] weather tool completed", {
              preview: previewUserMessage(userMessage.content),
              ok: weatherPayload.ok,
              code: weatherPayload.ok ? "ok" : weatherPayload.error.code
            });
          } else {
            weatherPayload = {
              ok: false,
              error: {
                code: "weather_tool_unavailable",
                message: "Weather service is unavailable."
              }
            };
            console.warn("[chat-service] weather tool unavailable", {
              preview: previewUserMessage(userMessage.content)
            });
          }
        }
      } catch (error) {
        if (abortController.signal.aborted || isAbortError(error)) {
          throw error;
        }
        console.warn("[chat-service] tool decision stage failed", {
          preview: previewUserMessage(userMessage.content),
          error: error instanceof Error ? error.message : String(error),
          usedHeuristicFallback: Boolean(heuristicWeatherDecision)
        });
        if (heuristicWeatherDecision) {
          weatherToolAttempted = true;
          if (this.weatherToolsClient) {
            weatherPayload = await this.weatherToolsClient.callWeather(
              heuristicWeatherDecision.arguments,
              abortController.signal
            );
            console.info("[chat-service] weather tool completed after fallback", {
              preview: previewUserMessage(userMessage.content),
              ok: weatherPayload.ok,
              code: weatherPayload.ok ? "ok" : weatherPayload.error.code
            });
          } else {
            weatherPayload = {
              ok: false,
              error: {
                code: "weather_tool_unavailable",
                message: "Weather service is unavailable."
              }
            };
            console.warn("[chat-service] weather tool unavailable after fallback", {
              preview: previewUserMessage(userMessage.content)
            });
          }
        } else {
          weatherToolAttempted = false;
        }
      }

      const messages =
        weatherToolAttempted && weatherPayload
          ? buildWeatherFinalMessages({
              settings,
              recentMessages,
              retrievedSources,
              weatherPayload
            })
          : buildChatMessages({
              settings,
              recentMessages,
              retrievedSources
            });
      const contextWindow = resolveContextWindow(settings.contextWindow, messages);

      const fullText = await this.streamClient.streamChat({
        model: settings.chatModel,
        messages,
        options: {
          temperature: settings.temperature,
          top_p: settings.topP,
          top_k: settings.topK,
          num_ctx: contextWindow
        },
        signal: abortController.signal,
        onToken: (token) => {
          if (token.kind === "thinking") {
            assistantMessage.thinking = `${assistantMessage.thinking ?? ""}${token.token}`;
          } else {
            assistantMessage.content += token.token;
          }
          events.onToken?.({
            requestId: request.requestId,
            conversationId: conversation.id,
            messageId: assistantMessage.id,
            kind: token.kind,
            token: token.token
          });
        }
      });

      assistantMessage.content = fullText.content;
      assistantMessage.thinking = fullText.thinking;
      conversation.updatedAt = nowIso();
      await this.store.saveConversation(conversation);
      if (!weatherToolAttempted && !likelyWeatherQuery) {
        await this.knowledgeClient.indexMemory(
          conversation.id,
          conversation.title,
          `User: ${userMessage.content}\nAssistant: ${assistantMessage.content}`,
          settings
        );
      }
      events.onDone?.({
        requestId: request.requestId,
        conversationId: conversation.id,
        message: assistantMessage
      });

      return {
        requestId: request.requestId,
        conversationId: conversation.id,
        userMessage,
        assistantMessage
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      assistantMessage.content = message;
      conversation.updatedAt = nowIso();
      await this.store.saveConversation(conversation);
      events.onError?.({
        requestId: request.requestId,
        conversationId: conversation.id,
        message
      });
      throw error;
    } finally {
      this.abortControllers.delete(request.requestId);
    }
  }
}
