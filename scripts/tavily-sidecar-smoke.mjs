#!/usr/bin/env node
/**
 * Full Tavily smoke: news aggregator (topic=news) + web search (general + finance).
 * Run against a live Python sidecar; the sidecar process must have TAVILY_API_KEY set.
 *
 * Prerequisites:
 *   export TAVILY_API_KEY="..."
 *   python3 python_tools/main.py --host 127.0.0.1 --port 8765
 *
 * Env:
 *   FINANCECHAT_TOOLS_BASE_URL / FINANCECHAT_WEATHER_BASE_URL - default http://127.0.0.1:8765
 *   TAVILY_SMOKE_STRICT_OK - if "1", all three calls must return { ok: true } with non-empty data
 *
 *   News (Tavily news topic via news-aggregator):
 *   TAVILY_SMOKE_NEWS_QUERY - default 贵州茅台
 *   TAVILY_SMOKE_NEWS_SCOPE - stock | sector | market | topic, default stock
 *   TAVILY_SMOKE_NEWS_DAYS - default 3
 *   TAVILY_SMOKE_NEWS_LIMIT - default 5
 *
 *   Web search general:
 *   TAVILY_SMOKE_WEB_GENERAL_QUERY - default "Python 3.13 release notes"
 *
 *   Web search finance:
 *   TAVILY_SMOKE_WEB_FINANCE_QUERY - default "美联储 利率 最新"
 *
 *   Web search limits (both general + finance):
 *   TAVILY_SMOKE_WEB_LIMIT - default 5 (1–20)
 */

const baseUrl = (process.env.FINANCECHAT_TOOLS_BASE_URL ?? process.env.FINANCECHAT_WEATHER_BASE_URL ?? "http://127.0.0.1:8765")
  .trim()
  .replace(/\/$/, "");
const strictOk = process.env.TAVILY_SMOKE_STRICT_OK === "1";

const newsQuery = (process.env.TAVILY_SMOKE_NEWS_QUERY ?? "贵州茅台").trim() || "贵州茅台";
const newsScope = normalizeNewsScope(process.env.TAVILY_SMOKE_NEWS_SCOPE ?? "stock");
const newsDays = clampInt(process.env.TAVILY_SMOKE_NEWS_DAYS, 3, 1, 30);
const newsLimit = clampInt(process.env.TAVILY_SMOKE_NEWS_LIMIT, 5, 1, 20);

const webGeneralQuery =
  (process.env.TAVILY_SMOKE_WEB_GENERAL_QUERY ?? "Python 3.13 release notes").trim() || "Python 3.13 release notes";
const webFinanceQuery = (process.env.TAVILY_SMOKE_WEB_FINANCE_QUERY ?? "美联储 利率 最新").trim() || "美联储 利率 最新";
const webLimit = clampInt(process.env.TAVILY_SMOKE_WEB_LIMIT, 5, 1, 20);

const healthUrl = `${baseUrl}/health`;
const newsUrl = `${baseUrl}/tools/news-aggregator`;
const webSearchUrl = `${baseUrl}/tools/web-search`;

function clampInt(raw, fallback, min, max) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function normalizeNewsScope(raw) {
  const s = String(raw ?? "stock").trim().toLowerCase();
  if (s === "sector" || s === "market" || s === "topic") {
    return s;
  }
  return "stock";
}

async function parseJsonResponse(response, label) {
  const text = await response.text();
  if (!response.ok) {
    console.error(`[tavily-smoke] ${label} HTTP ${response.status}: ${text.slice(0, 500)}`);
    process.exit(1);
  }
  try {
    return JSON.parse(text);
  } catch {
    console.error(`[tavily-smoke] ${label} not JSON: ${text.slice(0, 200)}`);
    process.exit(1);
  }
}

function assertOk(name, payload) {
  if (typeof payload !== "object" || payload === null || !("ok" in payload)) {
    console.error(`[tavily-smoke] ${name}: unexpected payload shape`);
    process.exit(1);
  }
  if (strictOk && payload.ok !== true) {
    console.error(`[tavily-smoke] ${name}: TAVILY_SMOKE_STRICT_OK=1 but ok is not true`, payload);
    process.exit(1);
  }
}

function summarizeNews(payload) {
  if (payload.ok !== true) {
    return `failed: ${payload.error?.code ?? "?"}`;
  }
  const n = Array.isArray(payload.result?.coreEvents) ? payload.result.coreEvents.length : 0;
  return `ok, coreEvents=${n}`;
}

function summarizeWeb(payload) {
  if (payload.ok !== true) {
    return `failed: ${payload.error?.code ?? "?"}`;
  }
  const n = Array.isArray(payload.result?.results) ? payload.result.results.length : 0;
  return `ok, results=${n}`;
}

async function main() {
  console.info(`[tavily-smoke] baseUrl=${baseUrl}`);
  console.info(`[tavily-smoke] TAVILY_SMOKE_STRICT_OK=${strictOk ? "1" : "0"}`);
  console.info(
    `[tavily-smoke] shell TAVILY_API_KEY set=${Boolean(process.env.TAVILY_API_KEY?.trim())} (sidecar must have key for live Tavily)`
  );

  const health = await parseJsonResponse(await fetch(healthUrl, { method: "GET" }), "GET /health");
  console.info("[tavily-smoke] health:", health);

  console.info(`[tavily-smoke] (1/3) POST /tools/news-aggregator query=${newsQuery} scope=${newsScope} days=${newsDays} limit=${newsLimit}`);
  const newsPayload = await parseJsonResponse(
    await fetch(newsUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: newsQuery, scope: newsScope, days: newsDays, limit: newsLimit })
    }),
    "POST /tools/news-aggregator"
  );
  assertOk("news-aggregator", newsPayload);
  console.info("[tavily-smoke] news:", newsPayload);
  console.info(`[tavily-smoke] news summary: ${summarizeNews(newsPayload)}`);
  if (strictOk && newsPayload.ok === true) {
    const events = Array.isArray(newsPayload.result?.coreEvents) ? newsPayload.result.coreEvents.length : 0;
    if (events < 1) {
      console.error("[tavily-smoke] strict: news returned no coreEvents");
      process.exit(1);
    }
  }

  console.info(`[tavily-smoke] (2/3) POST /tools/web-search topic=general query=${webGeneralQuery}`);
  const webGenPayload = await parseJsonResponse(
    await fetch(webSearchUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: webGeneralQuery, topic: "general", limit: webLimit })
    }),
    "POST /tools/web-search (general)"
  );
  assertOk("web-search-general", webGenPayload);
  console.info("[tavily-smoke] web general:", webGenPayload);
  console.info(`[tavily-smoke] web general summary: ${summarizeWeb(webGenPayload)}`);
  if (strictOk && webGenPayload.ok === true) {
    const n = Array.isArray(webGenPayload.result?.results) ? webGenPayload.result.results.length : 0;
    if (n < 1) {
      console.error("[tavily-smoke] strict: general web search returned no results");
      process.exit(1);
    }
  }

  console.info(`[tavily-smoke] (3/3) POST /tools/web-search topic=finance query=${webFinanceQuery}`);
  const webFinPayload = await parseJsonResponse(
    await fetch(webSearchUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: webFinanceQuery, topic: "finance", limit: webLimit })
    }),
    "POST /tools/web-search (finance)"
  );
  assertOk("web-search-finance", webFinPayload);
  console.info("[tavily-smoke] web finance:", webFinPayload);
  console.info(`[tavily-smoke] web finance summary: ${summarizeWeb(webFinPayload)}`);
  if (strictOk && webFinPayload.ok === true) {
    const n = Array.isArray(webFinPayload.result?.results) ? webFinPayload.result.results.length : 0;
    if (n < 1) {
      console.error("[tavily-smoke] strict: finance web search returned no results");
      process.exit(1);
    }
  }

  console.info("[tavily-smoke] all Tavily routes probed successfully (exit 0).");
}

main().catch((err) => {
  console.error("[tavily-smoke] fatal:", err);
  process.exit(1);
});
