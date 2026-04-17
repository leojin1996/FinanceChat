#!/usr/bin/env node
/**
 * HTTP smoke probe for the FinanceChat Tavily web search sidecar route.
 * Requires Node 18+ (global fetch) and a running Python sidecar with TAVILY_API_KEY.
 *
 * Env:
 *   FINANCECHAT_TOOLS_BASE_URL / FINANCECHAT_WEATHER_BASE_URL - base URL, default http://127.0.0.1:8765
 *   TAVILY_API_KEY - must be set in the sidecar process (export before python_tools/main.py)
 *   WEB_SEARCH_SMOKE_QUERY - default "Python asyncio documentation"
 *   WEB_SEARCH_SMOKE_TOPIC - general | finance, default general
 *   WEB_SEARCH_SMOKE_LIMIT - default 5
 *   WEB_SEARCH_SMOKE_STRICT_OK - if "1", require { ok: true } from /tools/web-search
 */

const baseUrl = (process.env.FINANCECHAT_TOOLS_BASE_URL ?? process.env.FINANCECHAT_WEATHER_BASE_URL ?? "http://127.0.0.1:8765")
  .trim()
  .replace(/\/$/, "");
const query = (process.env.WEB_SEARCH_SMOKE_QUERY ?? "Python asyncio documentation").trim() || "Python asyncio documentation";
const topicRaw = (process.env.WEB_SEARCH_SMOKE_TOPIC ?? "general").trim().toLowerCase();
const topic = topicRaw === "finance" ? "finance" : "general";
const limit = clampInt(process.env.WEB_SEARCH_SMOKE_LIMIT, 5, 1, 20);
const strictOk = process.env.WEB_SEARCH_SMOKE_STRICT_OK === "1";

const healthUrl = `${baseUrl}/health`;
const webSearchUrl = `${baseUrl}/tools/web-search`;

function clampInt(raw, fallback, min, max) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

async function parseJsonResponse(response, label) {
  const text = await response.text();
  if (!response.ok) {
    console.error(`[smoke] ${label} HTTP ${response.status}: ${text.slice(0, 500)}`);
    process.exit(1);
  }

  try {
    return JSON.parse(text);
  } catch {
    console.error(`[smoke] ${label} not JSON: ${text.slice(0, 200)}`);
    process.exit(1);
  }
}

async function main() {
  console.info(`[smoke] baseUrl=${baseUrl}`);
  console.info(`[smoke] query=${query} topic=${topic} limit=${limit}`);
  console.info(`[smoke] TAVILY_API_KEY present in shell=${Boolean(process.env.TAVILY_API_KEY?.trim())} (sidecar must also have it)`);

  const healthJson = await parseJsonResponse(await fetch(healthUrl, { method: "GET" }), "GET /health");
  console.info("[smoke] health:", healthJson);

  const body = { query, topic, limit };
  const webJson = await parseJsonResponse(
    await fetch(webSearchUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }),
    "POST /tools/web-search"
  );
  console.info("[smoke] web search response:", webJson);

  if (typeof webJson !== "object" || webJson === null || !("ok" in webJson)) {
    console.error("[smoke] unexpected web search payload shape (missing ok).");
    process.exit(1);
  }

  if (strictOk && webJson.ok !== true) {
    console.error("[smoke] WEB_SEARCH_SMOKE_STRICT_OK=1 but ok is not true.");
    process.exit(1);
  }

  if (webJson.ok === true) {
    const n = Array.isArray(webJson.result?.results) ? webJson.result.results.length : 0;
    if (strictOk && n < 1) {
      console.error("[smoke] WEB_SEARCH_SMOKE_STRICT_OK=1 but no results were returned.");
      process.exit(1);
    }
    console.info(`[smoke] live Tavily web search returned ${n} result(s).`);
  }

  if (webJson.ok === false && webJson.error) {
    console.warn(
      `[smoke] web search logical failure (sidecar up): ${webJson.error.code ?? "?"} - ${webJson.error.message ?? ""}`
    );
  }

  console.info("[smoke] done (exit 0).");
}

main().catch((err) => {
  console.error("[smoke] fatal:", err);
  process.exit(1);
});
