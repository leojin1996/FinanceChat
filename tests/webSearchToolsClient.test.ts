import { describe, expect, it, vi } from "vitest";
import { WebSearchToolsClient } from "@main/services/webSearchToolsClient";

describe("WebSearchToolsClient", () => {
  const validArgs = {
    query: "Python asyncio",
    topic: "general" as const,
    limit: 5
  };

  it("maps malformed success payload to web_search_tool_invalid_response", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, result: { summary: "bad" } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const client = new WebSearchToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(client.callWebSearch(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "web_search_tool_invalid_response",
        message: "Web search service returned an invalid response shape."
      }
    });
  });

  it("maps timeout to web_search_tool_timeout payload", async () => {
    const fetchImpl: typeof fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted.", "AbortError")),
          { once: true }
        );
      });
    }) as typeof fetch;
    const client = new WebSearchToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 5,
      fetchImpl
    });

    await expect(client.callWebSearch(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "web_search_tool_timeout",
        message: "Web search service request timed out."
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
    const client = new WebSearchToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 1000,
      fetchImpl
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort("user_stop"), 0);

    await expect(client.callWebSearch(validArgs, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
