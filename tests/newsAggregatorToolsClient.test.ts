import { describe, expect, it, vi } from "vitest";
import { NewsAggregatorToolsClient } from "@main/services/newsAggregatorToolsClient";

describe("NewsAggregatorToolsClient", () => {
  const validArgs = {
    query: "贵州茅台",
    scope: "stock" as const,
    days: 3,
    limit: 10
  };

  it("maps malformed success payload to news_aggregator_tool_invalid_response", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, result: { summary: "bad" } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const client = new NewsAggregatorToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(client.callNewsAggregator(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "news_aggregator_tool_invalid_response",
        message: "News aggregator service returned an invalid response shape."
      }
    });
  });

  it("maps timeout to news_aggregator_tool_timeout payload", async () => {
    const fetchImpl: typeof fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted.", "AbortError")),
          { once: true }
        );
      });
    }) as typeof fetch;
    const client = new NewsAggregatorToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 5,
      fetchImpl
    });

    await expect(client.callNewsAggregator(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "news_aggregator_tool_timeout",
        message: "News aggregator service request timed out."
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
    const client = new NewsAggregatorToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 1000,
      fetchImpl
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort("user_stop"), 0);

    await expect(client.callNewsAggregator(validArgs, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
