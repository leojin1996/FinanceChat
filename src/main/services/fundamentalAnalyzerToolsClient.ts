import type {
  FundamentalAnalyzerConclusion,
  FundamentalAnalyzerRiskFlag,
  FundamentalAnalyzerScore,
  FundamentalAnalyzerToolArguments,
  FundamentalAnalyzerToolResponse
} from "../../shared/types";

export interface FundamentalAnalyzerToolsClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_BASE_URL = "http://127.0.0.1:8765";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isScore = (value: unknown): value is FundamentalAnalyzerScore =>
  isRecord(value) &&
  [1, 2, 3, 4, 5].includes(value.score as number) &&
  typeof value.reason === "string";

const isRiskFlag = (value: unknown): value is FundamentalAnalyzerRiskFlag =>
  isRecord(value) &&
  (value.severity === "low" || value.severity === "medium" || value.severity === "high") &&
  typeof value.title === "string" &&
  typeof value.detail === "string";

const isConclusion = (value: unknown): value is FundamentalAnalyzerConclusion =>
  isRecord(value) &&
  typeof value.oneLineVerdict === "string" &&
  isStringArray(value.highlights) &&
  isStringArray(value.coreRisks) &&
  isStringArray(value.watchItems);

const isFundamentalAnalyzerToolResponse = (value: unknown): value is FundamentalAnalyzerToolResponse => {
  if (!isRecord(value)) {
    return false;
  }
  if (value.ok === true) {
    if (!isRecord(value.result) || !isRecord(value.result.resolvedCompany)) {
      return false;
    }
    return (
      typeof value.result.summary === "string" &&
      typeof value.result.market === "string" &&
      typeof value.result.analysisVersion === "string" &&
      typeof value.result.resolvedCompany.name === "string" &&
      typeof value.result.resolvedCompany.code === "string" &&
      isRecord(value.result.sourceBreakdown) &&
      isRecord(value.result.companyProfile) &&
      isRecord(value.result.scorecard) &&
      Object.values(value.result.scorecard).every((score) => isScore(score)) &&
      isRecord(value.result.financialQuality) &&
      isRecord(value.result.profitability) &&
      isRecord(value.result.growth) &&
      isRecord(value.result.valuation) &&
      isRecord(value.result.peerComparison) &&
      Array.isArray(value.result.riskFlags) &&
      value.result.riskFlags.every((entry) => isRiskFlag(entry)) &&
      isConclusion(value.result.conclusion) &&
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

const normalizeError = (error: unknown): FundamentalAnalyzerToolResponse => {
  if (error instanceof Error) {
    return {
      ok: false,
      error: {
        code: "fundamental_analyzer_tool_transport_error",
        message: error.message || "Fundamental analyzer service request failed."
      }
    };
  }

  return {
    ok: false,
    error: {
      code: "fundamental_analyzer_tool_unknown_error",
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

export class FundamentalAnalyzerToolsClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: FundamentalAnalyzerToolsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async callFundamentalAnalyzer(
    argumentsInput: FundamentalAnalyzerToolArguments,
    signal?: AbortSignal
  ): Promise<FundamentalAnalyzerToolResponse> {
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
      const response = await this.fetchImpl(`${this.baseUrl}/tools/fundamental-analyzer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(argumentsInput),
        signal: timeoutController.signal
      });

      if (!response.ok) {
        return {
          ok: false,
          error: {
            code: "fundamental_analyzer_tool_http_error",
            message: `Fundamental analyzer service returned ${response.status}.`
          }
        };
      }

      const payload = (await response.json()) as unknown;
      if (!isFundamentalAnalyzerToolResponse(payload)) {
        return {
          ok: false,
          error: {
            code: "fundamental_analyzer_tool_invalid_response",
            message: "Fundamental analyzer service returned an invalid response shape."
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
              code: "fundamental_analyzer_tool_timeout",
              message: "Fundamental analyzer service request timed out."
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
