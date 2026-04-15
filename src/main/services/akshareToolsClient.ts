import type { AkshareToolArguments, AkshareToolResponse } from "../../shared/types";

export interface AkshareToolsClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_BASE_URL = "http://127.0.0.1:8765";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isOptionalString = (value: unknown): value is string | undefined => value === undefined || typeof value === "string";

const isAkshareRow = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  return Object.values(value).every(
    (entry) => entry === null || typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean"
  );
};

const isTimeRange = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  return isOptionalString(value.startDate) && isOptionalString(value.endDate) && isOptionalString(value.period);
};

const isAkshareToolResponse = (value: unknown): value is AkshareToolResponse => {
  if (!isRecord(value)) {
    return false;
  }
  if (value.ok === true) {
    if (!isRecord(value.result)) {
      return false;
    }
    return (
      typeof value.result.summary === "string" &&
      typeof value.result.market === "string" &&
      typeof value.result.action === "string" &&
      typeof value.result.resolvedQuery === "string" &&
      typeof value.result.upstream === "string" &&
      isStringArray(value.result.columns) &&
      Array.isArray(value.result.rows) &&
      value.result.rows.every((row) => isAkshareRow(row)) &&
      isFiniteNumber(value.result.rowCount) &&
      typeof value.result.sampled === "boolean" &&
      (value.result.timeRange === undefined || isTimeRange(value.result.timeRange)) &&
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

const normalizeError = (error: unknown): AkshareToolResponse => {
  if (error instanceof Error) {
    return {
      ok: false,
      error: {
        code: "akshare_tool_transport_error",
        message: error.message || "AkShare service request failed."
      }
    };
  }

  return {
    ok: false,
    error: {
      code: "akshare_tool_unknown_error",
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

export class AkshareToolsClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AkshareToolsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async callAkshare(argumentsInput: AkshareToolArguments, signal?: AbortSignal): Promise<AkshareToolResponse> {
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
      const response = await this.fetchImpl(`${this.baseUrl}/tools/akshare`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(argumentsInput),
        signal: timeoutController.signal
      });

      if (!response.ok) {
        return {
          ok: false,
          error: {
            code: "akshare_tool_http_error",
            message: `AkShare service returned ${response.status}.`
          }
        };
      }

      const payload = (await response.json()) as unknown;
      if (!isAkshareToolResponse(payload)) {
        return {
          ok: false,
          error: {
            code: "akshare_tool_invalid_response",
            message: "AkShare service returned an invalid response shape."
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
              code: "akshare_tool_timeout",
              message: "AkShare service request timed out."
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
