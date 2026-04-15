#!/usr/bin/env node
/**
 * HTTP smoke probe for the FinanceChat AkShare Python sidecar.
 * Requires Node 18+ (global fetch).
 *
 * Env:
 *   FINANCECHAT_TOOLS_BASE_URL / FINANCECHAT_WEATHER_BASE_URL - base URL, default http://127.0.0.1:8765
 *   AKSHARE_SMOKE_MARKET - default stock
 *   AKSHARE_SMOKE_ACTION - default quote
 *   AKSHARE_SMOKE_QUERY - default 贵州茅台
 *   AKSHARE_SMOKE_STRICT_OK - if "1", require { ok: true } from /tools/akshare
 */

const baseUrl = (process.env.FINANCECHAT_TOOLS_BASE_URL ?? process.env.FINANCECHAT_WEATHER_BASE_URL ?? "http://127.0.0.1:8765")
  .trim()
  .replace(/\/$/, "");
const market = (process.env.AKSHARE_SMOKE_MARKET ?? "stock").trim() || "stock";
const action = (process.env.AKSHARE_SMOKE_ACTION ?? "quote").trim() || "quote";
const query = (process.env.AKSHARE_SMOKE_QUERY ?? "贵州茅台").trim();
const strictOk = process.env.AKSHARE_SMOKE_STRICT_OK === "1";

const healthUrl = `${baseUrl}/health`;
const akshareUrl = `${baseUrl}/tools/akshare`;

const body = JSON.stringify({
  market,
  action,
  query,
  startDate: "",
  endDate: "",
  period: "daily",
  adjust: "none",
  reportType: "balance_sheet",
  limit: 5
});

async function main() {
  console.info(`[smoke] baseUrl=${baseUrl}`);

  const healthRes = await fetch(healthUrl, { method: "GET" });
  const healthText = await healthRes.text();
  if (!healthRes.ok) {
    console.error(`[smoke] GET /health failed: ${healthRes.status} ${healthText}`);
    process.exit(1);
  }
  console.info("[smoke] health:", JSON.parse(healthText));

  const akshareRes = await fetch(akshareUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body
  });
  const akshareText = await akshareRes.text();
  if (!akshareRes.ok) {
    console.error(`[smoke] POST /tools/akshare HTTP ${akshareRes.status}: ${akshareText.slice(0, 500)}`);
    process.exit(1);
  }
  let akshareJson;
  try {
    akshareJson = JSON.parse(akshareText);
  } catch {
    console.error(`[smoke] POST /tools/akshare not JSON: ${akshareText.slice(0, 200)}`);
    process.exit(1);
  }
  console.info("[smoke] akshare response:", akshareJson);

  if (typeof akshareJson !== "object" || akshareJson === null || !("ok" in akshareJson)) {
    console.error("[smoke] unexpected akshare payload shape (missing ok).");
    process.exit(1);
  }

  if (strictOk && akshareJson.ok !== true) {
    console.error("[smoke] AKSHARE_SMOKE_STRICT_OK=1 but ok is not true.");
    process.exit(1);
  }

  if (akshareJson.ok === false && akshareJson.error) {
    console.warn(
      `[smoke] akshare logical failure (sidecar up): ${akshareJson.error.code ?? "?"} — ${akshareJson.error.message ?? ""}`
    );
  }

  console.info("[smoke] done (exit 0).");
}

main().catch((err) => {
  console.error("[smoke] fatal:", err);
  process.exit(1);
});
