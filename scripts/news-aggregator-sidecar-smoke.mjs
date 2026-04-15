#!/usr/bin/env node
/**
 * HTTP smoke probe for the FinanceChat Tavily news aggregator sidecar route.
 * Requires Node 18+ (global fetch) and a running Python sidecar.
 *
 * Env:
 *   FINANCECHAT_TOOLS_BASE_URL / FINANCECHAT_WEATHER_BASE_URL - base URL, default http://127.0.0.1:8765
 *   TAVILY_API_KEY - required by the Python sidecar for live Tavily requests
 *   NEWS_SMOKE_QUERY - default 贵州茅台
 *   NEWS_SMOKE_SCOPE - default stock
 *   NEWS_SMOKE_DAYS - default 3
 *   NEWS_SMOKE_LIMIT - default 5
 *   NEWS_SMOKE_STRICT_OK - if "1", require { ok: true } from /tools/news-aggregator
 */

const baseUrl = (process.env.FINANCECHAT_TOOLS_BASE_URL ?? process.env.FINANCECHAT_WEATHER_BASE_URL ?? "http://127.0.0.1:8765")
  .trim()
  .replace(/\/$/, "");
const query = (process.env.NEWS_SMOKE_QUERY ?? "贵州茅台").trim() || "贵州茅台";
const scope = (process.env.NEWS_SMOKE_SCOPE ?? "stock").trim() || "stock";
const days = clampInt(process.env.NEWS_SMOKE_DAYS, 3, 1, 30);
const limit = clampInt(process.env.NEWS_SMOKE_LIMIT, 5, 1, 20);
const strictOk = process.env.NEWS_SMOKE_STRICT_OK === "1";

const healthUrl = `${baseUrl}/health`;
const newsUrl = `${baseUrl}/tools/news-aggregator`;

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
  console.info(`[smoke] query=${query} scope=${scope} days=${days} limit=${limit}`);
  console.info(`[smoke] TAVILY_API_KEY present=${Boolean(process.env.TAVILY_API_KEY?.trim())}`);

  const healthJson = await parseJsonResponse(await fetch(healthUrl, { method: "GET" }), "GET /health");
  console.info("[smoke] health:", healthJson);

  const newsJson = await parseJsonResponse(
    await fetch(newsUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, scope, days, limit })
    }),
    "POST /tools/news-aggregator"
  );
  console.info("[smoke] news aggregator response:", newsJson);

  if (typeof newsJson !== "object" || newsJson === null || !("ok" in newsJson)) {
    console.error("[smoke] unexpected news aggregator payload shape (missing ok).");
    process.exit(1);
  }

  if (strictOk && newsJson.ok !== true) {
    console.error("[smoke] NEWS_SMOKE_STRICT_OK=1 but ok is not true.");
    process.exit(1);
  }

  if (newsJson.ok === true) {
    const events = Array.isArray(newsJson.result?.coreEvents) ? newsJson.result.coreEvents.length : 0;
    if (strictOk && events < 1) {
      console.error("[smoke] NEWS_SMOKE_STRICT_OK=1 but no coreEvents were returned.");
      process.exit(1);
    }
    console.info(`[smoke] live Tavily aggregation returned ${events} event(s).`);
  }

  if (newsJson.ok === false && newsJson.error) {
    console.warn(
      `[smoke] news aggregator logical failure (sidecar up): ${newsJson.error.code ?? "?"} - ${newsJson.error.message ?? ""}`
    );
  }

  console.info("[smoke] done (exit 0).");
}

main().catch((err) => {
  console.error("[smoke] fatal:", err);
  process.exit(1);
});
