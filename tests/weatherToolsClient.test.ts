import { describe, expect, it, vi } from "vitest";
import { WeatherToolsClient } from "@main/services/weatherToolsClient";

describe("WeatherToolsClient", () => {
  it("maps malformed success payload to weather_tool_invalid_response", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, result: { forecast: [] } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const client = new WeatherToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(
      client.callWeather({
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 2,
        includeLifestyleAdvice: true
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "weather_tool_invalid_response",
        message: "Weather service returned an invalid response shape."
      }
    });
  });

  it("throws AbortError on fetch abort", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    });
    const client = new WeatherToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(
      client.callWeather({
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 2,
        includeLifestyleAdvice: true
      })
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps timeout to weather_tool_timeout payload", async () => {
    const fetchImpl: typeof fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted.", "AbortError")),
          { once: true }
        );
      });
    }) as typeof fetch;
    const client = new WeatherToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 5,
      fetchImpl
    });

    await expect(
      client.callWeather({
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 2,
        includeLifestyleAdvice: true
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "weather_tool_timeout",
        message: "Weather service request timed out."
      }
    });
  });

  it("preserves caller cancellation as AbortError", async () => {
    const fetchImpl: typeof fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted.", "AbortError")),
          { once: true }
        );
      });
    }) as typeof fetch;
    const client = new WeatherToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 1000,
      fetchImpl
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort("user_stop"), 0);

    await expect(
      client.callWeather(
        {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 2,
          includeLifestyleAdvice: true
        },
        controller.signal
      )
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps transport failures to weather_tool_transport_error", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("socket hang up");
    });
    const client = new WeatherToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(
      client.callWeather({
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 2,
        includeLifestyleAdvice: true
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "weather_tool_transport_error",
        message: "socket hang up"
      }
    });
  });
});
