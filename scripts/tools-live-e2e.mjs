#!/usr/bin/env node
/**
 * Comprehensive live E2E probe for every FinanceChat Python sidecar tool.
 *
 * Starts a real Python sidecar, waits for /health, then calls:
 * - /tools/weather
 * - /tools/akshare
 * - /tools/fundamental-analyzer
 * - /tools/news-aggregator
 * - /tools/web-search
 *
 * Env:
 *   TOOLS_LIVE_E2E_STRICT - default "1"; if "1", all tools must return { ok: true }
 *   TOOLS_LIVE_E2E_KEEP_SERVER - if "1", leave the sidecar running after the test
 *   TOOLS_LIVE_E2E_DIRECT_NETWORK - if "1", clear proxy env and set NO_PROXY=* for the sidecar
 *   FINANCECHAT_PYTHON_BIN - Python executable, default python3
 *   TOOLS_E2E_PORT - fixed sidecar port; otherwise an available port is chosen
 *   WEATHER_E2E_CITY - default 北京
 *   AKSHARE_E2E_QUERY - default 贵州茅台
 *   FUNDAMENTAL_E2E_QUERY - default 贵州茅台
 *   NEWS_E2E_QUERY - default 贵州茅台
 *   WEB_SEARCH_E2E_QUERY - default Python asyncio documentation
 */

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const strict = process.env.TOOLS_LIVE_E2E_STRICT !== "0";
const keepServer = process.env.TOOLS_LIVE_E2E_KEEP_SERVER === "1";
const directNetwork = process.env.TOOLS_LIVE_E2E_DIRECT_NETWORK === "1";
const pythonBin = process.env.FINANCECHAT_PYTHON_BIN?.trim() || "python3";
const port = process.env.TOOLS_E2E_PORT ? clampInt(process.env.TOOLS_E2E_PORT, 8765, 1, 65535) : await pickPort();
const baseUrl = `http://127.0.0.1:${port}`;

const weatherCity = process.env.WEATHER_E2E_CITY?.trim() || "北京";
const marketQuery = process.env.AKSHARE_E2E_QUERY?.trim() || "贵州茅台";
const fundamentalQuery = process.env.FUNDAMENTAL_E2E_QUERY?.trim() || marketQuery;
const newsQuery = process.env.NEWS_E2E_QUERY?.trim() || marketQuery;
const webSearchQuery = process.env.WEB_SEARCH_E2E_QUERY?.trim() || "Python asyncio documentation";

function clampInt(raw, fallback, min, max) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function pickPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const selected = typeof addr === "object" && addr ? addr.port : 0;
      server.close(() => resolve(selected));
    });
  });
}

function startSidecar() {
  const childEnv = { ...process.env };
  if (directNetwork) {
    for (const key of [
      "http_proxy",
      "https_proxy",
      "all_proxy",
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "ALL_PROXY"
    ]) {
      delete childEnv[key];
    }
    childEnv.NO_PROXY = "*";
    childEnv.no_proxy = "*";
  }

  const child = spawn(pythonBin, ["python_tools/main.py", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });

  child.stdout.on("data", (chunk) => {
    const line = chunk.toString().trim();
    if (line) {
      console.info(`[sidecar] ${line}`);
    }
  });
  child.stderr.on("data", (chunk) => {
    const line = chunk.toString().trim();
    if (line) {
      console.warn(`[sidecar] ${line}`);
    }
  });

  return child;
}

async function waitForHealth(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) {
        return await response.json();
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(250);
  }
  throw new Error(`Sidecar did not become healthy at ${baseUrl}: ${lastError}`);
}

async function postJson(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${path} returned non-JSON: ${text.slice(0, 200)}`);
  }
  if (!response.ok) {
    throw new Error(`${path} returned HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  return json;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function okSummary(name, payload) {
  if (payload.ok === true) {
    return {
      name,
      ok: true,
      summary: payload.result?.summary ?? summarizeResult(name, payload.result)
    };
  }
  return {
    name,
    ok: false,
    summary: `${payload.error?.code ?? "unknown"}: ${payload.error?.message ?? ""}`
  };
}

function summarizeResult(name, result) {
  if (name === "weather") {
    return `${result?.resolvedLocation?.city ?? "unknown"} ${result?.current?.temperatureC ?? "n/a"}C`;
  }
  if (name === "akshare") {
    return `${result?.resolvedQuery ?? "unknown"} rows=${result?.rowCount ?? "n/a"}`;
  }
  if (name === "web") {
    const n = Array.isArray(result?.results) ? result.results.length : 0;
    return `${result?.query ?? "unknown"} results=${n}`;
  }
  return "ok";
}

function validateWeather(payload) {
  assert(payload.ok === true, `weather failed: ${JSON.stringify(payload.error)}`);
  assert(typeof payload.result?.resolvedLocation?.city === "string", "weather missing resolvedLocation.city");
  assert(typeof payload.result?.current?.temperatureC === "number", "weather missing current.temperatureC");
  assert(Array.isArray(payload.result?.forecast), "weather missing forecast array");
}

function validateAkshare(payload) {
  assert(payload.ok === true, `akshare failed: ${JSON.stringify(payload.error)}`);
  assert(typeof payload.result?.summary === "string", "akshare missing summary");
  assert(Array.isArray(payload.result?.rows), "akshare missing rows array");
  assert(typeof payload.result?.rowCount === "number", "akshare missing rowCount");
}

function validateFundamental(payload) {
  assert(payload.ok === true, `fundamental analyzer failed: ${JSON.stringify(payload.error)}`);
  assert(typeof payload.result?.summary === "string", "fundamental missing summary");
  assert(typeof payload.result?.resolvedCompany?.name === "string", "fundamental missing resolvedCompany.name");
  assert(typeof payload.result?.conclusion?.oneLineVerdict === "string", "fundamental missing conclusion.oneLineVerdict");
}

function validateNews(payload) {
  assert(payload.ok === true, `news aggregator failed: ${JSON.stringify(payload.error)}`);
  assert(typeof payload.result?.summary === "string", "news missing summary");
  assert(Array.isArray(payload.result?.coreEvents), "news missing coreEvents array");
  assert(payload.result.coreEvents.length > 0, "news returned no coreEvents");
  assert(payload.result?.sourcesUsed?.includes("Tavily"), "news missing Tavily source marker");
}

function validateWebSearch(payload) {
  assert(payload.ok === true, `web search failed: ${JSON.stringify(payload.error)}`);
  assert(typeof payload.result?.summary === "string", "web search missing summary");
  assert(Array.isArray(payload.result?.results), "web search missing results array");
  assert(payload.result?.sourcesUsed?.includes("Tavily"), "web search missing Tavily source marker");
}

function validateIfStrict(name, payload) {
  try {
    if (name === "weather") {
      validateWeather(payload);
    } else if (name === "akshare") {
      validateAkshare(payload);
    } else if (name === "fundamental") {
      validateFundamental(payload);
    } else if (name === "news") {
      validateNews(payload);
    } else if (name === "web") {
      validateWebSearch(payload);
    }
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function run() {
  console.info(`[e2e] strict=${strict}`);
  console.info(`[e2e] baseUrl=${baseUrl}`);
  console.info(`[e2e] directNetwork=${directNetwork}`);
  console.info("[e2e] secret availability is checked inside the sidecar; secret values are never printed.");

  const child = startSidecar();
  const summaries = [];
  let childExited = false;
  child.once("exit", (code, signal) => {
    childExited = true;
    if (!keepServer) {
      console.info(`[e2e] sidecar exited code=${code} signal=${signal ?? "none"}`);
    }
  });

  try {
    const health = await waitForHealth();
    console.info("[e2e] health:", health);

    const validationFailures = [];
    const weather = await postJson("/tools/weather", {
      locationQuery: weatherCity,
      useIpLocation: false,
      days: 3,
      includeLifestyleAdvice: true
    });
    summaries.push(okSummary("weather", weather));
    validationFailures.push(["weather", validateIfStrict("weather", weather)]);

    const akshare = await postJson("/tools/akshare", {
      market: "stock",
      action: "quote",
      query: marketQuery,
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 5
    });
    summaries.push(okSummary("akshare", akshare));
    validationFailures.push(["akshare", validateIfStrict("akshare", akshare)]);

    const fundamental = await postJson("/tools/fundamental-analyzer", {
      query: fundamentalQuery,
      market: "cn_stock"
    });
    summaries.push(okSummary("fundamental", fundamental));
    validationFailures.push(["fundamental", validateIfStrict("fundamental", fundamental)]);

    const news = await postJson("/tools/news-aggregator", {
      query: newsQuery,
      scope: "stock",
      days: 3,
      limit: 5
    });
    summaries.push(okSummary("news", news));
    validationFailures.push(["news", validateIfStrict("news", news)]);

    const webSearch = await postJson("/tools/web-search", {
      query: webSearchQuery,
      topic: "general",
      limit: 5
    });
    summaries.push(okSummary("web", webSearch));
    validationFailures.push(["web", validateIfStrict("web", webSearch)]);

    console.info("[e2e] summaries:");
    for (const item of summaries) {
      console.info(`- ${item.name}: ${item.ok ? "ok" : "failed"} - ${item.summary}`);
    }

    const failures = validationFailures.filter(([, error]) => error);
    if (strict && failures.length > 0) {
      for (const [name, error] of failures) {
        console.error(`[e2e] validation failure ${name}: ${error}`);
      }
      throw new Error(`Strict tools E2E failed for ${failures.map(([name]) => name).join(", ")}`);
    }

    if (!strict) {
      console.info(`[e2e] diagnostic mode failures=${failures.length}`);
    }
  } finally {
    if (!keepServer && !childExited) {
      child.kill("SIGTERM");
    }
  }
}

run().catch((error) => {
  console.error("[e2e] fatal:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
