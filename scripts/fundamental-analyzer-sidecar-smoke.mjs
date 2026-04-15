#!/usr/bin/env node
/**
 * HTTP smoke probe for the FinanceChat fundamental analyzer Python sidecar route.
 * Requires Node 18+ (global fetch).
 *
 * Env:
 *   FINANCECHAT_TOOLS_BASE_URL / FINANCECHAT_WEATHER_BASE_URL - base URL, default http://127.0.0.1:8765
 *   FUNDAMENTAL_SMOKE_QUERY - default 贵州茅台
 *   FUNDAMENTAL_SMOKE_MARKET - default cn_stock
 *   FUNDAMENTAL_SMOKE_STRICT_OK - if "1", require { ok: true } from /tools/fundamental-analyzer
 */

const baseUrl = (process.env.FINANCECHAT_TOOLS_BASE_URL ?? process.env.FINANCECHAT_WEATHER_BASE_URL ?? "http://127.0.0.1:8765")
  .trim()
  .replace(/\/$/, "");
const query = (process.env.FUNDAMENTAL_SMOKE_QUERY ?? "贵州茅台").trim() || "贵州茅台";
const market = (process.env.FUNDAMENTAL_SMOKE_MARKET ?? "cn_stock").trim() || "cn_stock";
const strictOk = process.env.FUNDAMENTAL_SMOKE_STRICT_OK === "1";

const healthUrl = `${baseUrl}/health`;
const analyzeUrl = `${baseUrl}/tools/fundamental-analyzer`;

async function main() {
  console.info(`[smoke] baseUrl=${baseUrl}`);

  const healthRes = await fetch(healthUrl, { method: "GET" });
  const healthText = await healthRes.text();
  if (!healthRes.ok) {
    console.error(`[smoke] GET /health failed: ${healthRes.status} ${healthText}`);
    process.exit(1);
  }
  console.info("[smoke] health:", JSON.parse(healthText));

  const analyzeRes = await fetch(analyzeUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, market })
  });
  const analyzeText = await analyzeRes.text();
  if (!analyzeRes.ok) {
    console.error(`[smoke] POST /tools/fundamental-analyzer HTTP ${analyzeRes.status}: ${analyzeText.slice(0, 500)}`);
    process.exit(1);
  }

  let analyzeJson;
  try {
    analyzeJson = JSON.parse(analyzeText);
  } catch {
    console.error(`[smoke] POST /tools/fundamental-analyzer not JSON: ${analyzeText.slice(0, 200)}`);
    process.exit(1);
  }

  console.info("[smoke] fundamental analyzer response:", analyzeJson);

  if (typeof analyzeJson !== "object" || analyzeJson === null || !("ok" in analyzeJson)) {
    console.error("[smoke] unexpected payload shape (missing ok).");
    process.exit(1);
  }

  if (strictOk && analyzeJson.ok !== true) {
    console.error("[smoke] FUNDAMENTAL_SMOKE_STRICT_OK=1 but ok is not true.");
    process.exit(1);
  }

  if (analyzeJson.ok === false && analyzeJson.error) {
    console.warn(
      `[smoke] logical failure (sidecar up): ${analyzeJson.error.code ?? "?"} — ${analyzeJson.error.message ?? ""}`
    );
  }

  console.info("[smoke] done (exit 0).");
}

main().catch((err) => {
  console.error("[smoke] fatal:", err);
  process.exit(1);
});
