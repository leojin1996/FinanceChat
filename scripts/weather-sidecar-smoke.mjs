#!/usr/bin/env node
/**
 * HTTP smoke probe for the FinanceChat weather Python sidecar.
 * Requires Node 18+ (global fetch).
 *
 * Env:
 *   FINANCECHAT_WEATHER_BASE_URL - base URL, default http://127.0.0.1:8765
 *   WEATHER_SMOKE_CITY - named city for POST body, default Beijing
 *   WEATHER_SMOKE_STRICT_OK - if "1", require { ok: true } from /tools/weather
 */

const baseUrl = (process.env.FINANCECHAT_WEATHER_BASE_URL ?? "http://127.0.0.1:8765")
  .trim()
  .replace(/\/$/, "");
const city = (process.env.WEATHER_SMOKE_CITY ?? "Beijing").trim() || "Beijing";
const strictOk = process.env.WEATHER_SMOKE_STRICT_OK === "1";

const healthUrl = `${baseUrl}/health`;
const weatherUrl = `${baseUrl}/tools/weather`;

const body = JSON.stringify({
  locationQuery: city,
  useIpLocation: false,
  days: 3,
  includeLifestyleAdvice: true
});

async function main() {
  console.info(`[smoke] baseUrl=${baseUrl}`);

  const healthRes = await fetch(healthUrl, { method: "GET" });
  const healthText = await healthRes.text();
  if (!healthRes.ok) {
    console.error(`[smoke] GET /health failed: ${healthRes.status} ${healthText}`);
    process.exit(1);
  }
  let healthJson;
  try {
    healthJson = JSON.parse(healthText);
  } catch {
    console.error(`[smoke] GET /health not JSON: ${healthText.slice(0, 200)}`);
    process.exit(1);
  }
  console.info(`[smoke] health:`, healthJson);

  const weatherRes = await fetch(weatherUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body
  });
  const weatherText = await weatherRes.text();
  if (!weatherRes.ok) {
    console.error(`[smoke] POST /tools/weather HTTP ${weatherRes.status}: ${weatherText.slice(0, 500)}`);
    process.exit(1);
  }
  let weatherJson;
  try {
    weatherJson = JSON.parse(weatherText);
  } catch {
    console.error(`[smoke] POST /tools/weather not JSON: ${weatherText.slice(0, 200)}`);
    process.exit(1);
  }
  console.info(`[smoke] weather response:`, weatherJson);

  if (typeof weatherJson !== "object" || weatherJson === null || !("ok" in weatherJson)) {
    console.error("[smoke] unexpected weather payload shape (missing ok).");
    process.exit(1);
  }

  if (strictOk && weatherJson.ok !== true) {
    console.error("[smoke] WEATHER_SMOKE_STRICT_OK=1 but ok is not true.");
    process.exit(1);
  }

  if (weatherJson.ok === false && weatherJson.error) {
    console.warn(
      `[smoke] weather logical failure (sidecar up): ${weatherJson.error.code ?? "?"} — ${weatherJson.error.message ?? ""}`
    );
  }

  console.info("[smoke] done (exit 0).");
}

main().catch((err) => {
  console.error("[smoke] fatal:", err);
  process.exit(1);
});
