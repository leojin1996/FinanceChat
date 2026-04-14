import { randomUUID } from "node:crypto";
import { buildChatMessages, buildToolDecisionMessages, buildWeatherFinalMessages } from "./prompt";
import { parseToolDecisionJson } from "./toolDecision";
import type { AppStore } from "./appStore";
import type {
  ChatDoneEvent,
  ChatErrorEvent,
  ChatSendRequest,
  ChatSendResult,
  ChatTokenEvent,
  Conversation,
  Message,
  RetrievedSource,
  Settings,
  WeatherToolArguments,
  WeatherToolResponse
} from "../../shared/types";
import type { ChatOnceInput, StreamChatInput, StreamChatResult } from "./ollamaClient";

export interface ChatStreamClient {
  streamChat(input: StreamChatInput): Promise<StreamChatResult>;
}

export interface ChatDecisionClient {
  chatOnce(input: ChatOnceInput): Promise<string>;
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
}

export interface ChatWeatherToolsClient {
  callWeather(argumentsInput: WeatherToolArguments, signal?: AbortSignal): Promise<WeatherToolResponse>;
}

const nowIso = (): string => new Date().toISOString();
const isAbortError = (error: unknown): boolean =>
  (error instanceof Error && error.name === "AbortError") ||
  (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError");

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
  private readonly abortControllers = new Map<string, AbortController>();

  constructor(
    store: AppStore,
    streamClient: ChatStreamClient,
    knowledgeClient: ChatKnowledgeClient,
    decisionClient?: ChatDecisionClient,
    weatherToolsClient?: ChatWeatherToolsClient
  ) {
    this.store = store;
    this.streamClient = streamClient;
    this.decisionClient = decisionClient ?? {
      chatOnce: async () => '{"tool":"none"}'
    };
    this.knowledgeClient = knowledgeClient;
    this.weatherToolsClient = weatherToolsClient;
  }

  stop(requestId: string): void {
    this.abortControllers.get(requestId)?.abort();
    this.abortControllers.delete(requestId);
  }

  async send(request: ChatSendRequest, events: ChatServiceEvents = {}): Promise<ChatSendResult> {
    const settings = await this.store.getSettings();
    const createdAt = nowIso();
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
      memoryEnabled: request.memoryEnabled,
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
      let weatherToolAttempted = false;
      let weatherPayload: WeatherToolResponse | null = null;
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
        const decision = parseToolDecisionJson(decisionRaw);
        if (decision?.tool === "weather") {
          weatherToolAttempted = true;
          if (this.weatherToolsClient) {
            weatherPayload = await this.weatherToolsClient.callWeather(decision.arguments, abortController.signal);
          } else {
            weatherPayload = {
              ok: false,
              error: {
                code: "weather_tool_unavailable",
                message: "Weather service is unavailable."
              }
            };
          }
        }
      } catch (error) {
        if (abortController.signal.aborted || isAbortError(error)) {
          throw error;
        }
        weatherToolAttempted = false;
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
      if (!weatherToolAttempted) {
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
