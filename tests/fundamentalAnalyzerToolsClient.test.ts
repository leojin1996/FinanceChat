import { describe, expect, it, vi } from "vitest";
import { FundamentalAnalyzerToolsClient } from "@main/services/fundamentalAnalyzerToolsClient";

describe("FundamentalAnalyzerToolsClient", () => {
  const validArgs = {
    query: "贵州茅台",
    market: "cn_stock" as const
  };

  it("returns a structured invalid-response error for malformed payloads", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, result: { summary: "bad" } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const client = new FundamentalAnalyzerToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(client.callFundamentalAnalyzer(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "fundamental_analyzer_tool_invalid_response",
        message: "Fundamental analyzer service returned an invalid response shape."
      }
    });
  });

  it("maps timeout failures to a structured timeout error", async () => {
    const fetchImpl: typeof fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted.", "AbortError")),
          { once: true }
        );
      });
    }) as typeof fetch;
    const client = new FundamentalAnalyzerToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 5,
      fetchImpl
    });

    await expect(client.callFundamentalAnalyzer(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "fundamental_analyzer_tool_timeout",
        message: "Fundamental analyzer service request timed out."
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
    const client = new FundamentalAnalyzerToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 1000,
      fetchImpl
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort("user_stop"), 0);

    await expect(client.callFundamentalAnalyzer(validArgs, controller.signal)).rejects.toMatchObject({
      name: "AbortError"
    });
  });
});
