import type { WeatherToolArguments, WeatherToolResponse } from "../../shared/types";

export interface WeatherToolsClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_BASE_URL = "http://127.0.0.1:8765";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isOptionalNumber = (value: unknown): value is number | undefined => value === undefined || isFiniteNumber(value);

const isOptionalString = (value: unknown): value is string | undefined => value === undefined || typeof value === "string";

const isResolvedLocation = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.city === "string" &&
    isOptionalString(value.region) &&
    typeof value.country === "string" &&
    isFiniteNumber(value.latitude) &&
    isFiniteNumber(value.longitude) &&
    typeof value.timezone === "string" &&
    (value.source === "user-input" || value.source === "ip-geolocation")
  );
};

const isCurrentConditions = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isFiniteNumber(value.temperatureC) &&
    isOptionalNumber(value.apparentTemperatureC) &&
    isFiniteNumber(value.weatherCode) &&
    isOptionalNumber(value.windSpeedKph) &&
    typeof value.isDay === "boolean"
  );
};

const isForecastDay = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.date === "string" &&
    isFiniteNumber(value.weatherCode) &&
    isFiniteNumber(value.tempMinC) &&
    isFiniteNumber(value.tempMaxC) &&
    isOptionalNumber(value.precipitationProbabilityMax)
  );
};

const isAirQuality = (value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isOptionalNumber(value.aqi) &&
    isOptionalNumber(value.pm2_5) &&
    isOptionalNumber(value.pm10) &&
    isOptionalString(value.category)
  );
};

const isWeatherToolResponse = (value: unknown): value is WeatherToolResponse => {
  if (!isRecord(value)) {
    return false;
  }

  const record = value;
  if (record.ok === true) {
    if (!isRecord(record.result)) {
      return false;
    }
    return (
      isResolvedLocation(record.result.resolvedLocation) &&
      isCurrentConditions(record.result.current) &&
      Array.isArray(record.result.forecast) &&
      record.result.forecast.every((entry) => isForecastDay(entry)) &&
      (record.result.airQuality === undefined || isAirQuality(record.result.airQuality))
    );
  }
  if (record.ok === false) {
    const error = record.error;
    return (
      typeof error === "object" &&
      error !== null &&
      typeof (error as Record<string, unknown>).code === "string" &&
      typeof (error as Record<string, unknown>).message === "string"
    );
  }
  return false;
};

const normalizeError = (error: unknown): WeatherToolResponse => {
  if (error instanceof Error) {
    return {
      ok: false,
      error: {
        code: "weather_tool_transport_error",
        message: error.message || "Weather service request failed."
      }
    };
  }

  return {
    ok: false,
    error: {
      code: "weather_tool_unknown_error",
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

export class WeatherToolsClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WeatherToolsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async callWeather(argumentsInput: WeatherToolArguments, signal?: AbortSignal): Promise<WeatherToolResponse> {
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
      const response = await this.fetchImpl(`${this.baseUrl}/tools/weather`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(argumentsInput),
        signal: timeoutController.signal
      });

      if (!response.ok) {
        return {
          ok: false,
          error: {
            code: "weather_tool_http_error",
            message: `Weather service returned ${response.status}.`
          }
        };
      }

      const payload = (await response.json()) as unknown;
      if (!isWeatherToolResponse(payload)) {
        return {
          ok: false,
          error: {
            code: "weather_tool_invalid_response",
            message: "Weather service returned an invalid response shape."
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
              code: "weather_tool_timeout",
              message: "Weather service request timed out."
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
