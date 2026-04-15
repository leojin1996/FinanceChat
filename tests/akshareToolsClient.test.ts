import { describe, expect, it, vi } from "vitest";
import { AkshareToolsClient } from "@main/services/akshareToolsClient";

describe("AkshareToolsClient", () => {
  const validArgs = {
    market: "stock" as const,
    action: "quote" as const,
    query: "贵州茅台",
    startDate: "",
    endDate: "",
    period: "daily" as const,
    adjust: "none" as const,
    reportType: "balance_sheet" as const,
    limit: 10
  };

  it("maps malformed success payload to akshare_tool_invalid_response", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, result: { rows: [] } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const client = new AkshareToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      fetchImpl
    });

    await expect(client.callAkshare(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "akshare_tool_invalid_response",
        message: "AkShare service returned an invalid response shape."
      }
    });
  });

  it("maps timeout to akshare_tool_timeout payload", async () => {
    const fetchImpl: typeof fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("The operation was aborted.", "AbortError")),
          { once: true }
        );
      });
    }) as typeof fetch;
    const client = new AkshareToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 5,
      fetchImpl
    });

    await expect(client.callAkshare(validArgs)).resolves.toEqual({
      ok: false,
      error: {
        code: "akshare_tool_timeout",
        message: "AkShare service request timed out."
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
    const client = new AkshareToolsClient({
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 1000,
      fetchImpl
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort("user_stop"), 0);

    await expect(client.callAkshare(validArgs, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
