import type {
  NewsAggregatorEvent,
  NewsAggregatorSentimentOverview,
  NewsAggregatorToolArguments,
  NewsAggregatorToolResponse
} from "../../shared/types";

export interface NewsAggregatorToolsClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_BASE_URL = "http://127.0.0.1:8765";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isOptionalNumber = (value: unknown): value is number | undefined => value === undefined || isFiniteNumber(value);

const isOptionalString = (value: unknown): value is string | undefined => value === undefined || typeof value === "string";

const isSentimentOverview = (value: unknown): value is NewsAggregatorSentimentOverview =>
  isRecord(value) &&
  isFiniteNumber(value.positive) &&
  isFiniteNumber(value.negative) &&
  isFiniteNumber(value.neutral) &&
  typeof value.temperature === "string";

const isNewsEvent = (value: unknown): value is NewsAggregatorEvent =>
  isRecord(value) &&
  typeof value.title === "string" &&
  typeof value.url === "string" &&
  typeof value.source === "string" &&
  typeof value.content === "string" &&
  isOptionalString(value.publishedDate) &&
  typeof value.sentiment === "string" &&
  isOptionalNumber(value.score);

const isNewsAggregatorToolResponse = (value: unknown): value is NewsAggregatorToolResponse => {
  if (!isRecord(value)) {
    return false;
  }
  if (value.ok === true) {
    if (!isRecord(value.result)) {
      return false;
    }
    return (
      typeof value.result.summary === "string" &&
      typeof value.result.query === "string" &&
      typeof value.result.scope === "string" &&
      isFiniteNumber(value.result.days) &&
      isSentimentOverview(value.result.sentimentOverview) &&
      Array.isArray(value.result.coreEvents) &&
      value.result.coreEvents.every((entry) => isNewsEvent(entry)) &&
      isStringArray(value.result.storylines) &&
      isStringArray(value.result.watchItems) &&
      isStringArray(value.result.sourcesUsed) &&
      (value.result.notes === undefined || isStringArray(value.result.notes))
    );
  }
  if (value.ok === false) {
    return (
      isRecord(value.error) &&
      typeof value.error.code === "string" &&
      typeof value.error.message === "string" &&
      (value.error.details === undefined || isRecord(value.error.details))
    );
  }
  return false;
};

const normalizeError = (error: unknown): NewsAggregatorToolResponse => {
  if (error instanceof Error) {
    return {
      ok: false,
      error: {
        code: "news_aggregator_tool_transport_error",
        message: error.message || "News aggregator service request failed."
      }
    };
  }

  return {
    ok: false,
    error: {
      code: "news_aggregator_tool_unknown_error",
      message: String(error)
    }
  };
};

const isAbortError = (error: unknown): boolean =>
  (error instanceof Error && error.name === "AbortError") || (isRecord(error) && error.name === "AbortError");

const createAbortError = (): Error => {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
};

export class NewsAggregatorToolsClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: NewsAggregatorToolsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async callNewsAggregator(
    argumentsInput: NewsAggregatorToolArguments,
    signal?: AbortSignal
  ): Promise<NewsAggregatorToolResponse> {
    const timeoutController = new AbortController();
    let timeoutTriggered = false;
    const timeout = setTimeout(() => {
      timeoutTriggered = true;
      timeoutController.abort();
    }, this.timeoutMs);
    const onAbort = (): void => timeoutController.abort(signal?.reason);

    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeout);
        throw createAbortError();
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/tools/news-aggregator`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(argumentsInput),
        signal: timeoutController.signal
      });

      if (!response.ok) {
        return {
          ok: false,
          error: {
            code: "news_aggregator_tool_http_error",
            message: `News aggregator service returned ${response.status}.`
          }
        };
      }

      const payload = (await response.json()) as unknown;
      if (!isNewsAggregatorToolResponse(payload)) {
        return {
          ok: false,
          error: {
            code: "news_aggregator_tool_invalid_response",
            message: "News aggregator service returned an invalid response shape."
          }
        };
      }

      return payload;
    } catch (error) {
      if (timeoutController.signal.aborted || isAbortError(error)) {
        if (signal?.aborted) {
          throw createAbortError();
        }
        if (timeoutTriggered) {
          return {
            ok: false,
            error: {
              code: "news_aggregator_tool_timeout",
              message: "News aggregator service request timed out."
            }
          };
        }
        throw createAbortError();
      }
      return normalizeError(error);
    } finally {
      clearTimeout(timeout);
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  }
}
