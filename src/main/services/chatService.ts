import { randomUUID } from "node:crypto";
import {
  buildChatMessages,
  buildToolDecisionMessages,
  buildToolLoopMessages,
  buildWeatherFinalMessages,
  type OllamaChatMessage
} from "./prompt";
import {
  inferAkshareToolArguments,
  inferFundamentalAnalyzerToolArguments,
  inferNewsAggregatorToolArguments,
  inferWeatherToolDecision,
  parseToolDecisionJson
} from "./toolDecision";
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

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

type ToolFailurePayload = {
  ok: false;
  error: {
    code: string;
    message: string;
  };
};

const isToolFailurePayload = (value: unknown): value is ToolFailurePayload => {
  if (!isRecord(value) || value.ok !== false || !isRecord(value.error)) {
    return false;
  }

  return typeof value.error.code === "string" && typeof value.error.message === "string";
};

const extractToolQuery = (rawArgs: unknown): string => {
  if (!isRecord(rawArgs) || typeof rawArgs.query !== "string") {
    return "";
  }

  return rawArgs.query.trim();
};

const buildToolLoopModelFailureFallback = (
  language: Settings["language"],
  lastToolSummary: string | null
): string => {
  if (language === "en-US") {
    return lastToolSummary
      ? `The tool call finished, but the model failed while drafting the final answer. Last tool status: ${lastToolSummary}`
      : "The tool call finished, but the model failed while drafting the final answer. Please try again.";
  }

  return lastToolSummary
    ? `工具调用已完成，但模型总结阶段失败。最后工具状态：${lastToolSummary}`
    : "工具调用已完成，但模型总结阶段失败。请稍后重试。";
};

const isGenericToolFollowUp = (content: string): boolean => {
  const normalized = content.replace(/\s+/g, " ").trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  const genericPatterns = [
    "what would you like to know about this information?",
    "what would you like to know about this information",
    "what else would you like to know about this information?",
    "what else would you like to know about this information",
    "what would you like to know about this company?",
    "what would you like to know about this company",
    "你还想了解这方面的什么信息",
    "您还想了解这方面的什么信息",
    "你想了解这方面的什么信息",
    "您想了解这方面的什么信息",
    "关于这些信息你还想了解什么",
    "关于这些信息您还想了解什么"
  ];

  return genericPatterns.some((pattern) => normalized === pattern);
};

const buildToolGenericFollowUpFallback = (
  language: Settings["language"],
  lastToolSummary: string | null
): string => {
  if (!lastToolSummary) {
    return buildToolLoopModelFailureFallback(language, lastToolSummary);
  }

  if (language === "en-US") {
    return `Here is the direct conclusion based on the tool result: ${lastToolSummary}`;
  }

  return `我已经根据工具结果整理出直接结论：${lastToolSummary}`;
};

const buildToolFailureFallback = (
  language: Settings["language"],
  toolName: string,
  rawArgs: unknown,
  failure: ToolFailurePayload
): string => {
  const query = extractToolQuery(rawArgs);

  if (toolName === "fundamental_analyzer.analyze_company") {
    if (failure.error.code === "fundamental_analyzer_upstream_transport_error") {
      if (language === "en-US") {
        return query
          ? `Unable to fetch fundamental data for ${query}: the fundamental tool cannot currently reach its upstream data source. Please try again later.`
          : "Unable to fetch fundamental data: the fundamental tool cannot currently reach its upstream data source. Please try again later.";
      }

      return query
        ? `暂时无法获取${query}的基本面数据：基本面工具当前无法连接上游数据源。请稍后重试。`
        : "暂时无法获取基本面数据：基本面工具当前无法连接上游数据源。请稍后重试。";
    }

    if (language === "en-US") {
      return query
        ? `Unable to complete the fundamental analysis for ${query}: ${failure.error.code}. Please try again later.`
        : `Unable to complete the fundamental analysis: ${failure.error.code}. Please try again later.`;
    }

    return query
      ? `暂时无法完成${query}的基本面分析：${failure.error.code}。请稍后重试。`
      : `暂时无法完成基本面分析：${failure.error.code}。请稍后重试。`;
  }

  if (language === "en-US") {
    return `The tool returned a failure payload (${failure.error.code}). Please try again later.`;
  }

  return `工具返回失败（${failure.error.code}）。请稍后重试。`;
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
    heuristicFundamentalDecision: FundamentalAnalyzerToolArguments | null;
    heuristicNewsDecision: NewsAggregatorToolArguments | null;
    heuristicAkshareDecision: AkshareToolArguments | null;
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
    let lastToolSummary: string | null = null;

    for (let round = 1; round <= 4; round += 1) {
      let response: ChatWithToolsResult;
      try {
        response = await this.decisionClient.chatWithTools({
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
      } catch (error) {
        if (!usedTools) {
          throw error;
        }

        const message = error instanceof Error ? error.message : String(error);
        console.warn("[chat-service] native tool loop summary stage failed after tool execution", {
          preview: previewUserMessage(input.userMessage.content),
          round,
          error: message,
          lastToolSummary
        });
        input.pushTrace({
          step: "agent_loop_completed",
          round,
          summary: lastToolSummary ?? undefined,
          error: message
        });
        return {
          content: buildToolLoopModelFailureFallback(input.settings.language, lastToolSummary),
          usedTools
        };
      }

      let toolCalls = response.message.toolCalls ?? [];
      const assistantThinking = response.message.thinking;
      const assistantContent = response.message.content;

      if (toolCalls.length === 0 && round === 1) {
        if (input.heuristicWeatherDecision) {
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
            heuristicTool: "weather.get_weather",
            inferredLocation: input.heuristicWeatherDecision.arguments.locationQuery || "ip"
          });
        } else if (input.heuristicFundamentalDecision && this.fundamentalAnalyzerToolsClient) {
          toolCalls = [
            {
              type: "function",
              function: {
                name: "fundamental_analyzer.analyze_company",
                arguments: input.heuristicFundamentalDecision
              }
            }
          ];
          console.warn("[chat-service] native tool loop used heuristic first call", {
            preview: previewUserMessage(input.userMessage.content),
            heuristicTool: "fundamental_analyzer.analyze_company",
            query: input.heuristicFundamentalDecision.query
          });
        } else if (input.heuristicNewsDecision && this.newsAggregatorToolsClient) {
          toolCalls = [
            {
              type: "function",
              function: {
                name: "news_aggregator.aggregate_news",
                arguments: input.heuristicNewsDecision
              }
            }
          ];
          console.warn("[chat-service] native tool loop used heuristic first call", {
            preview: previewUserMessage(input.userMessage.content),
            heuristicTool: "news_aggregator.aggregate_news",
            query: input.heuristicNewsDecision.query,
            scope: input.heuristicNewsDecision.scope
          });
        } else if (input.heuristicAkshareDecision && this.akshareToolsClient) {
          toolCalls = [
            {
              type: "function",
              function: {
                name: "akshare.query_market_data",
                arguments: input.heuristicAkshareDecision
              }
            }
          ];
          console.warn("[chat-service] native tool loop used heuristic first call", {
            preview: previewUserMessage(input.userMessage.content),
            heuristicTool: "akshare.query_market_data",
            query: input.heuristicAkshareDecision.query,
            action: input.heuristicAkshareDecision.action
          });
        }
      }

      if (toolCalls.length === 0) {
        if (usedTools && isGenericToolFollowUp(assistantContent) && lastToolSummary) {
          input.pushTrace({
            step: "agent_loop_completed",
            round,
            summary: lastToolSummary,
            error: "post_tool_generic_follow_up"
          });
          return {
            content: buildToolGenericFollowUpFallback(input.settings.language, lastToolSummary),
            thinking: assistantThinking,
            usedTools
          };
        }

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
          lastToolSummary = execution.summary;
          input.pushTrace({
            step: "tool_call_succeeded",
            round,
            toolName: execution.toolName,
            callId: call.function.index !== undefined ? String(call.function.index) : undefined,
            argumentsJson: JSON.stringify(execution.args),
            resultJson: JSON.stringify(execution.result),
            summary: execution.summary
          });
          if (isToolFailurePayload(execution.result)) {
            const fallbackError = `${execution.result.error.code}: ${execution.result.error.message}`;
            console.warn("[chat-service] native tool loop short-circuited on tool failure payload", {
              preview: previewUserMessage(input.userMessage.content),
              toolName: execution.toolName,
              error: fallbackError,
              round
            });
            input.pushTrace({
              step: "agent_loop_completed",
              round,
              summary: execution.summary,
              error: fallbackError
            });
            return {
              content: buildToolFailureFallback(
                input.settings.language,
                execution.toolName,
                execution.args,
                execution.result
              ),
              usedTools
            };
          }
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
          lastToolSummary = `${call.function.name} execution failed: ${message}`;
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
    const heuristicFundamentalDecision = inferFundamentalAnalyzerToolArguments(request.content);
    const heuristicNewsDecision = inferNewsAggregatorToolArguments(request.content);
    const heuristicAkshareDecision = inferAkshareToolArguments(request.content);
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
          heuristicFundamentalDecision,
          heuristicNewsDecision,
          heuristicAkshareDecision,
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
