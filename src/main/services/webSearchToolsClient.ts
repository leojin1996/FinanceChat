import type { WebSearchResultItem, WebSearchToolArguments, WebSearchToolResponse } from "../../shared/types";

export interface WebSearchToolsClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_BASE_URL = "http://127.0.0.1:8765";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isWebSearchTopic = (value: unknown): value is WebSearchToolArguments["topic"] =>
  value === "general" || value === "finance";

const isWebSearchResultItem = (value: unknown): value is WebSearchResultItem => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.title === "string" &&
    typeof value.url === "string" &&
    typeof value.content === "string"
  );
};

const isWebSearchToolResponse = (value: unknown): value is WebSearchToolResponse => {
  if (!isRecord(value)) {
    return false;
  }
  if (value.ok === true) {
    if (!isRecord(value.result)) {
      return false;
    }
    const r = value.result;
    return (
      typeof r.summary === "string" &&
      typeof r.query === "string" &&
      isWebSearchTopic(r.topic) &&
      Array.isArray(r.results) &&
      r.results.every((entry) => isWebSearchResultItem(entry)) &&
      Array.isArray(r.sourcesUsed) &&
      r.sourcesUsed.every((entry) => typeof entry === "string") &&
      (r.notes === undefined || (Array.isArray(r.notes) && r.notes.every((n) => typeof n === "string")))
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

const normalizeError = (error: unknown): WebSearchToolResponse => {
  if (error instanceof Error) {
    return {
      ok: false,
      error: {
        code: "web_search_tool_transport_error",
        message: error.message || "Web search service request failed."
      }
    };
  }

  return {
    ok: false,
    error: {
      code: "web_search_tool_unknown_error",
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

export class WebSearchToolsClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WebSearchToolsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async callWebSearch(argumentsInput: WebSearchToolArguments, signal?: AbortSignal): Promise<WebSearchToolResponse> {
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
      const response = await this.fetchImpl(`${this.baseUrl}/tools/web-search`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(argumentsInput),
        signal: timeoutController.signal
      });

      if (!response.ok) {
        return {
          ok: false,
          error: {
            code: "web_search_tool_http_error",
            message: `Web search service returned ${response.status}.`
          }
        };
      }

      const payload = (await response.json()) as unknown;
      if (!isWebSearchToolResponse(payload)) {
        return {
          ok: false,
          error: {
            code: "web_search_tool_invalid_response",
            message: "Web search service returned an invalid response shape."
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
              code: "web_search_tool_timeout",
              message: "Web search service request timed out."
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
