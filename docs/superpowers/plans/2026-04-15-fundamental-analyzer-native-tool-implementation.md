# Fundamental Analyzer Native Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a built-in `fundamental_analyzer.analyze_company` native tool that performs structured A-share fundamental analysis with Tushare Pro as the primary provider and AkShare as fallback or supplemental data.

**Architecture:** Extend the existing native tool stack with a new shared contract, Electron-side client, and tool-registry entry. Add a Python sidecar route that orchestrates company resolution, Tushare-first data fetching, AkShare fallback, metrics and valuation calculations, scorecard generation, risk flags, and structured response formatting. Package and smoke-test the sidecar so dev and frozen builds both support the new tool.

**Tech Stack:** Electron, TypeScript, Vitest, Python 3.12, Tushare Pro, AkShare, pandas, PyInstaller

---

## File Structure

- Create: `src/main/services/fundamentalAnalyzerToolsClient.ts`
  Purpose: post requests to `/tools/fundamental-analyzer`, validate the response shape, and normalize timeout or transport failures.
- Modify: `src/shared/types.ts`
  Purpose: add the shared input and output contract for `fundamental_analyzer.analyze_company`.
- Modify: `src/main/services/toolRegistry.ts`
  Purpose: register the new tool definition, normalize arguments, and summarize results.
- Modify: `src/main/services/chatService.ts`
  Purpose: wire the new tool into the native Ollama tool loop without adding heuristic fallback.
- Modify: `src/main/index.ts`
  Purpose: instantiate the new client and inject it into `ChatService`.
- Create: `tests/fundamentalAnalyzerToolsClient.test.ts`
  Purpose: cover HTTP, timeout, abort, malformed JSON, and invalid-response behavior.
- Modify: `tests/toolRegistry.test.ts`
  Purpose: verify registration, argument normalization, and execution dispatch for the new tool.
- Modify: `tests/chatService.test.ts`
  Purpose: verify the native tool loop can execute `fundamental_analyzer.analyze_company`.
- Modify: `python_tools/models.py`
  Purpose: add request parsing and response payload types for the new tool.
- Modify: `python_tools/server.py`
  Purpose: add `POST /tools/fundamental-analyzer`.
- Create: `python_tools/tools/fundamental_analyzer_resolvers.py`
  Purpose: resolve A-share company names and codes into normalized identifiers and provider-ready symbols.
- Create: `python_tools/tools/fundamental_analyzer_data.py`
  Purpose: encapsulate Tushare-first and AkShare-fallback data acquisition.
- Create: `python_tools/tools/fundamental_analyzer_metrics.py`
  Purpose: compute normalized trends, quality metrics, peer metrics, and valuation inputs.
- Create: `python_tools/tools/fundamental_analyzer_scoring.py`
  Purpose: compute the scorecard and risk flags.
- Create: `python_tools/tools/fundamental_analyzer_formatters.py`
  Purpose: turn the internal analysis model into the public structured response contract.
- Create: `python_tools/tools/fundamental_analyzer_router.py`
  Purpose: orchestrate end-to-end analysis, degradation behavior, and structured failures.
- Create: `python_tools/tests/test_fundamental_analyzer_resolvers.py`
  Purpose: verify code and name resolution, ambiguity handling, and unsupported-market errors.
- Create: `python_tools/tests/test_fundamental_analyzer_metrics.py`
  Purpose: verify trend calculations, peer summary shaping, and DCF input derivation.
- Create: `python_tools/tests/test_fundamental_analyzer_scoring.py`
  Purpose: verify scorecard weighting and risk-flag triggers.
- Create: `python_tools/tests/test_fundamental_analyzer_formatters.py`
  Purpose: verify full and partial structured responses.
- Create: `python_tools/tests/test_fundamental_analyzer_router.py`
  Purpose: verify Tushare-first provider routing, AkShare fallback, degradation, and failure paths.
- Modify: `python_tools/tests/test_models.py`
  Purpose: cover `FundamentalAnalyzerToolRequest` parsing and defaults.
- Modify: `python_tools/tests/test_server.py`
  Purpose: cover the new route and ensure weather and AkShare do not regress.
- Modify: `python_tools/requirements-sidecar.txt`
  Purpose: add `tushare`.
- Modify: `scripts/build-python-tools.sh`
  Purpose: validate `tushare` is installed and bundle it in the frozen sidecar.
- Create: `scripts/fundamental-analyzer-sidecar-smoke.mjs`
  Purpose: run a real HTTP smoke request against `/tools/fundamental-analyzer`.
- Modify: `package.json`
  Purpose: add a `smoke:fundamental` script.
- Modify: `README.md`
  Purpose: document `TUSHARE_TOKEN`, dev-sidecar setup, and smoke commands.
- Create: `docs/superpowers/smoke/2026-04-15-fundamental-analyzer-sidecar-smoke.md`
  Purpose: record the manual smoke checklist and expected outcomes.

## Acceptance Criteria Mapping

- `fundamental_analyzer.analyze_company` is visible in the native tool registry and callable by the model.
- Input normalization trims `query`, defaults `market` to `cn_stock`, and rejects unsupported explicit markets.
- The sidecar returns structured success payloads with company profile, scorecard, financial quality, profitability, growth, valuation, peer comparison, risk flags, conclusion, source breakdown, and notes.
- The implementation uses Tushare Pro as the primary A-share fundamental provider and AkShare as fallback or supplemental source.
- Missing non-critical provider data returns partial analysis plus notes instead of failing the whole request.
- Missing core data returns a structured error rather than invented analysis.
- Weather and AkShare behavior remain unchanged.
- `npm run lint`, targeted Vitest suites, Python unit tests, and dev or packaged smoke commands pass.

## Task 1: Shared Contract And Electron Client

**Files:**
- Modify: `src/shared/types.ts`
- Create: `src/main/services/fundamentalAnalyzerToolsClient.ts`
- Create: `tests/fundamentalAnalyzerToolsClient.test.ts`

- [ ] **Step 1: Write the failing client tests**

```ts
import { describe, expect, it, vi } from "vitest";
import { FundamentalAnalyzerToolsClient } from "@main/services/fundamentalAnalyzerToolsClient";

describe("FundamentalAnalyzerToolsClient", () => {
  it("returns a structured invalid-response error for malformed payloads", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" }
    }));
    const client = new FundamentalAnalyzerToolsClient({ baseUrl: "http://127.0.0.1:8765", fetchImpl });

    const result = await client.callFundamentalAnalyzer({ query: "贵州茅台" });

    expect(result).toEqual({
      ok: false,
      error: {
        code: "fundamental_analyzer_tool_invalid_response",
        message: "Fundamental analyzer service returned an invalid response shape."
      }
    });
  });

  it("maps timeout failures to a structured timeout error", async () => {
    const fetchImpl = vi.fn(
      () => new Promise<Response>((_resolve, reject) => setTimeout(() => reject(new DOMException("Aborted", "AbortError")), 20))
    );
    const client = new FundamentalAnalyzerToolsClient({ baseUrl: "http://127.0.0.1:8765", fetchImpl, timeoutMs: 1 });

    const result = await client.callFundamentalAnalyzer({ query: "贵州茅台" });

    expect(result.ok).toBe(false);
    expect(result.error.code).toBe("fundamental_analyzer_tool_timeout");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/fundamentalAnalyzerToolsClient.test.ts`
Expected: FAIL because the client and shared contract do not exist yet.

- [ ] **Step 3: Add the shared argument and response types**

```ts
export type FundamentalAnalyzerMarket = "cn_stock" | "hk_stock" | "us_stock";

export interface FundamentalAnalyzerToolArguments {
  query: string;
  market?: FundamentalAnalyzerMarket;
}

export interface FundamentalAnalyzerScore {
  score: 1 | 2 | 3 | 4 | 5;
  reason: string;
}

export interface FundamentalAnalyzerToolResponse =
  | {
      ok: true;
      result: {
        summary: string;
        market: FundamentalAnalyzerMarket;
        analysisVersion: string;
        resolvedCompany: {
          name: string;
          code: string;
          tsCode?: string;
          exchange?: string;
          industry?: string;
        };
        sourceBreakdown: Record<string, string>;
        companyProfile: Record<string, unknown>;
        scorecard: Record<string, FundamentalAnalyzerScore>;
        financialQuality: Record<string, unknown>;
        profitability: Record<string, unknown>;
        growth: Record<string, unknown>;
        valuation: Record<string, unknown>;
        peerComparison: Record<string, unknown>;
        riskFlags: Array<{ severity: "low" | "medium" | "high"; title: string; detail: string }>;
        conclusion: Record<string, unknown>;
        notes?: string[];
      };
    }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        details?: Record<string, unknown>;
      };
    };
```

- [ ] **Step 4: Implement the minimal Electron-side client**

```ts
export class FundamentalAnalyzerToolsClient {
  constructor(private readonly options: FundamentalAnalyzerToolsClientOptions = {}) {}

  async callFundamentalAnalyzer(
    argumentsInput: FundamentalAnalyzerToolArguments,
    signal?: AbortSignal
  ): Promise<FundamentalAnalyzerToolResponse> {
    const timeoutController = new AbortController();
    const response = await this.fetchImpl(`${this.baseUrl}/tools/fundamental-analyzer`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(argumentsInput),
      signal: timeoutController.signal
    });
    if (!response.ok) {
      return {
        ok: false,
        error: {
          code: "fundamental_analyzer_tool_http_error",
          message: `Fundamental analyzer service returned ${response.status}.`
        }
      };
    }
    const payload = (await response.json()) as unknown;
    return isFundamentalAnalyzerToolResponse(payload)
      ? payload
      : {
          ok: false,
          error: {
            code: "fundamental_analyzer_tool_invalid_response",
            message: "Fundamental analyzer service returned an invalid response shape."
          }
        };
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -- tests/fundamentalAnalyzerToolsClient.test.ts`
Expected: PASS with shape validation, timeout mapping, and transport handling covered.

## Task 2: Tool Registry And Chat Loop Wiring

**Files:**
- Modify: `src/main/services/toolRegistry.ts`
- Modify: `src/main/services/chatService.ts`
- Modify: `src/main/index.ts`
- Modify: `tests/toolRegistry.test.ts`
- Modify: `tests/chatService.test.ts`

- [ ] **Step 1: Write the failing registry and chat-loop tests**

```ts
it("exposes fundamental analyzer in the tool registry", () => {
  const registry = createToolRegistry({
    weather: { callWeather: vi.fn() },
    akshare: { callAkshare: vi.fn() },
    fundamentalAnalyzer: { callFundamentalAnalyzer: vi.fn() }
  });

  expect(registry.listDefinitions().map((tool) => tool.function.name)).toContain("fundamental_analyzer.analyze_company");
});

it("runs the native tool loop for a fundamental analysis prompt", async () => {
  const callFundamentalAnalyzer = vi.fn(async () => ({
    ok: true,
    result: {
      summary: "贵州茅台财务质量优秀，估值偏高。",
      market: "cn_stock",
      analysisVersion: "v1_cn_stock",
      resolvedCompany: { name: "贵州茅台", code: "600519", tsCode: "600519.SH", industry: "白酒" },
      sourceBreakdown: { companyProfile: "tushare", valuation: "akshare" },
      companyProfile: {},
      scorecard: {
        financialQuality: { score: 5, reason: "现金流和利润匹配度高" },
        profitability: { score: 5, reason: "毛利率和ROE长期领先" },
        growth: { score: 4, reason: "增速放缓但仍稳定" },
        valuation: { score: 2, reason: "估值高于同行" },
        risk: { score: 4, reason: "财务红旗较少" },
        overall: { score: 4, reason: "基本面强但估值贵" }
      },
      financialQuality: {},
      profitability: {},
      growth: {},
      valuation: {},
      peerComparison: {},
      riskFlags: [],
      conclusion: { oneLineVerdict: "值得长期跟踪，但需关注估值。", highlights: [], coreRisks: [], watchItems: [] }
    }
  }));

  const result = await service.send(request, events);

  expect(callFundamentalAnalyzer).toHaveBeenCalledWith({ query: "贵州茅台", market: "cn_stock" }, expect.any(AbortSignal));
  expect(result.assistantMessage.content).toContain("贵州茅台");
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/toolRegistry.test.ts tests/chatService.test.ts`
Expected: FAIL because the registry and chat service do not yet know about the new tool.

- [ ] **Step 3: Extend the registry with argument normalization and summaries**

```ts
export interface ToolRegistryDependencies {
  weather?: { callWeather(args: WeatherToolArguments, signal?: AbortSignal): Promise<WeatherToolResponse> };
  akshare?: { callAkshare(args: AkshareToolArguments, signal?: AbortSignal): Promise<AkshareToolResponse> };
  fundamentalAnalyzer?: {
    callFundamentalAnalyzer(
      args: FundamentalAnalyzerToolArguments,
      signal?: AbortSignal
    ): Promise<FundamentalAnalyzerToolResponse>;
  };
}

const FUNDAMENTAL_ANALYZER_TOOL_NAME = "fundamental_analyzer.analyze_company";

const normalizeFundamentalAnalyzerArgs = (rawArgs: unknown): FundamentalAnalyzerToolArguments => {
  if (!isRecord(rawArgs)) {
    return { query: "", market: "cn_stock" };
  }
  const query = typeof rawArgs.query === "string" ? rawArgs.query.trim() : "";
  const explicitMarket = typeof rawArgs.market === "string" ? rawArgs.market : undefined;
  if (explicitMarket && !["cn_stock", "hk_stock", "us_stock"].includes(explicitMarket)) {
    throw new Error("Unsupported fundamental analyzer market.");
  }
  return { query, market: explicitMarket ?? "cn_stock" };
};
```

- [ ] **Step 4: Wire the new client into `ChatService` and app bootstrap**

```ts
export interface ChatFundamentalAnalyzerToolsClient {
  callFundamentalAnalyzer(
    argumentsInput: FundamentalAnalyzerToolArguments,
    signal?: AbortSignal
  ): Promise<FundamentalAnalyzerToolResponse>;
}

constructor(
  store: AppStore,
  streamClient: ChatStreamClient,
  knowledgeClient: ChatKnowledgeClient,
  decisionClient?: ChatDecisionClient,
  weatherToolsClient?: ChatWeatherToolsClient,
  akshareToolsClient?: ChatAkshareToolsClient,
  fundamentalAnalyzerToolsClient?: ChatFundamentalAnalyzerToolsClient
) {
  this.toolRegistry =
    weatherToolsClient || akshareToolsClient || fundamentalAnalyzerToolsClient
      ? createToolRegistry({
          weather: weatherToolsClient,
          akshare: akshareToolsClient,
          fundamentalAnalyzer: fundamentalAnalyzerToolsClient
        })
      : null;
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -- tests/toolRegistry.test.ts tests/chatService.test.ts`
Expected: PASS with the new tool registered and the native loop able to execute it.

## Task 3: Python Request Models And HTTP Route

**Files:**
- Modify: `python_tools/models.py`
- Modify: `python_tools/server.py`
- Modify: `python_tools/tests/test_models.py`
- Modify: `python_tools/tests/test_server.py`

- [ ] **Step 1: Write the failing Python contract and route tests**

```python
def test_fundamental_analyzer_request_defaults(self):
    req = FundamentalAnalyzerToolRequest.from_json({"query": " 贵州茅台 "})
    self.assertEqual(req, FundamentalAnalyzerToolRequest(query="贵州茅台", market="cn_stock"))

def test_server_handles_fundamental_analyzer_route(self):
    with run_test_server() as base_url:
        response = urllib.request.urlopen(
            urllib.request.Request(
                f"{base_url}/tools/fundamental-analyzer",
                data=json.dumps({"query": "贵州茅台"}).encode("utf-8"),
                headers={"content-type": "application/json"},
                method="POST",
            )
        )
        payload = json.loads(response.read().decode("utf-8"))
        self.assertIn("ok", payload)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest python_tools.tests.test_models python_tools.tests.test_server -v`
Expected: FAIL because the request dataclass and route do not exist.

- [ ] **Step 3: Add the request and response contract**

```python
@dataclass
class FundamentalAnalyzerToolRequest:
    query: str = ""
    market: str = "cn_stock"

    @staticmethod
    def from_json(data: Any) -> FundamentalAnalyzerToolRequest | None:
        if not isinstance(data, dict):
            return None
        query = data.get("query", "")
        market = data.get("market", "cn_stock")
        if not isinstance(query, str) or not isinstance(market, str):
            return None
        normalized_query = query.strip()
        normalized_market = market.strip() or "cn_stock"
        if normalized_market not in {"cn_stock", "hk_stock", "us_stock"}:
            return FundamentalAnalyzerToolRequest(query=normalized_query, market=normalized_market)
        return FundamentalAnalyzerToolRequest(query=normalized_query, market=normalized_market)
```

- [ ] **Step 4: Add `/tools/fundamental-analyzer` to the HTTP server**

```python
if path not in {"/tools/weather", "/tools/akshare", "/tools/fundamental-analyzer"}:
    self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": {"code": "not_found", "message": "Unknown path."}})
    return

if path == "/tools/fundamental-analyzer":
    req = FundamentalAnalyzerToolRequest.from_json(data)
    if req is None:
        self._send_json(HTTPStatus.BAD_REQUEST, err_response("invalid_arguments", "Invalid fundamental analyzer arguments."))
        return
    result = run_fundamental_analyzer_tool(req)
    self._send_json(HTTPStatus.OK, dict(result))
    return
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `python3 -m unittest python_tools.tests.test_models python_tools.tests.test_server -v`
Expected: PASS with request parsing and route coverage in place.

## Task 4: Provider Resolution And Data Acquisition

**Files:**
- Create: `python_tools/tools/fundamental_analyzer_resolvers.py`
- Create: `python_tools/tools/fundamental_analyzer_data.py`
- Create: `python_tools/tests/test_fundamental_analyzer_resolvers.py`
- Create: `python_tools/tests/test_fundamental_analyzer_router.py`
- Modify: `python_tools/requirements-sidecar.txt`

- [ ] **Step 1: Write the failing resolver and provider tests**

```python
def test_resolve_cn_stock_by_name(self):
    resolver = FundamentalAnalyzerResolver(
        tushare_search=lambda: pd.DataFrame([{"symbol": "600519", "ts_code": "600519.SH", "name": "贵州茅台", "industry": "白酒"}]),
        akshare_search=lambda: pd.DataFrame(),
    )
    resolved = resolver.resolve("贵州茅台", "cn_stock")
    self.assertEqual(resolved.code, "600519")
    self.assertEqual(resolved.ts_code, "600519.SH")

def test_router_falls_back_to_akshare_when_tushare_transport_fails(self):
    data_client = FakeDataClient(
        tushare_error=RuntimeError("token expired"),
        akshare_payload={"company_profile": {"businessSummary": "白酒龙头"}}
    )
    result = run_fundamental_analyzer_tool(
        FundamentalAnalyzerToolRequest(query="贵州茅台"),
        resolver=FakeResolver(),
        data_client=data_client,
    )
    self.assertTrue(result["ok"])
    self.assertIn("notes", result["result"])
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest python_tools.tests.test_fundamental_analyzer_resolvers python_tools.tests.test_fundamental_analyzer_router -v`
Expected: FAIL because the resolver and provider modules do not exist.

- [ ] **Step 3: Add the resolver model**

```python
@dataclass(frozen=True)
class ResolvedCompany:
    market: str
    query: str
    code: str
    ts_code: str | None
    name: str
    exchange: str | None
    industry: str | None

class FundamentalAnalyzerResolver:
    def resolve(self, query: str, market: str) -> ResolvedCompany:
        if market != "cn_stock":
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_market_not_supported",
                f"Unsupported market: {market}.",
                {"market": market},
            )
        catalog = self._load_cn_catalog()
        exact = catalog[catalog["name"].astype(str).str.strip() == query.strip()]
        if exact.empty:
            exact = catalog[catalog["symbol"].astype(str).str.strip() == query.strip()]
        if exact.empty:
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_company_resolution_failed",
                f"Could not resolve company: {query}.",
                {"query": query, "market": market},
            )
        if exact["ts_code"].nunique() > 1:
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_company_resolution_ambiguous",
                f"Multiple companies matched: {query}.",
                {"query": query, "matches": exact["name"].head(10).tolist()},
            )
        row = exact.iloc[0]
        return ResolvedCompany(
            market=market,
            query=query,
            code=str(row["symbol"]).strip(),
            ts_code=str(row["ts_code"]).strip(),
            name=str(row["name"]).strip(),
            exchange=str(row.get("exchange", "")).strip() or None,
            industry=str(row.get("industry", "")).strip() or None,
        )
```

- [ ] **Step 4: Add Tushare-first data acquisition with AkShare fallback**

```python
class FundamentalAnalyzerDataClient:
    def __init__(self, tushare_token: str | None = None, tushare_module: Any = tushare, ak_module: Any = ak):
        self._tushare_token = tushare_token or os.getenv("TUSHARE_TOKEN", "").strip()
        self._tushare_module = tushare_module
        self._ak_module = ak_module

    def fetch_company_bundle(self, company: ResolvedCompany) -> dict[str, Any]:
        notes: list[str] = []
        providers: dict[str, str] = {}
        bundle = self._fetch_from_tushare(company, notes, providers)
        return self._fill_from_akshare(company, bundle, notes, providers)
```

- [ ] **Step 5: Add the new dependency**

```text
akshare>=1.18.49
pandas>=2.0
tushare>=1.4.21
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `python3 -m unittest python_tools.tests.test_fundamental_analyzer_resolvers python_tools.tests.test_fundamental_analyzer_router -v`
Expected: PASS with resolver coverage and provider fallback behavior exercised.

## Task 5: Metrics, Scoring, Formatting, And Router Orchestration

**Files:**
- Create: `python_tools/tools/fundamental_analyzer_metrics.py`
- Create: `python_tools/tools/fundamental_analyzer_scoring.py`
- Create: `python_tools/tools/fundamental_analyzer_formatters.py`
- Create: `python_tools/tools/fundamental_analyzer_router.py`
- Create: `python_tools/tests/test_fundamental_analyzer_metrics.py`
- Create: `python_tools/tests/test_fundamental_analyzer_scoring.py`
- Create: `python_tools/tests/test_fundamental_analyzer_formatters.py`
- Modify: `python_tools/tests/test_fundamental_analyzer_router.py`

- [ ] **Step 1: Write the failing metrics and scoring tests**

```python
def test_build_quality_metrics(self):
    bundle = {
        "income": pd.DataFrame([{"end_date": "20241231", "revenue": 100.0, "n_income": 50.0}]),
        "cashflow": pd.DataFrame([{"end_date": "20241231", "n_cashflow_act": 55.0}]),
        "balancesheet": pd.DataFrame([{"end_date": "20241231", "total_assets": 300.0, "total_liab": 90.0}]),
        "fina_indicator": pd.DataFrame([{"end_date": "20241231", "roe": 28.5, "grossprofit_margin": 91.0}]),
    }
    metrics = build_analysis_metrics(bundle)
    self.assertGreater(metrics["financial_quality"]["cash_conversion_ratio"], 1.0)

def test_build_scorecard_penalizes_expensive_valuation(self):
    scorecard, risk_flags = build_scorecard({
        "financial_quality": {"cash_conversion_ratio": 1.1, "debt_to_asset": 0.30},
        "profitability": {"roe": 28.0, "gross_margin_trend": "stable"},
        "growth": {"revenue_growth_trend": "moderate"},
        "valuation": {"relative_valuation": "expensive", "margin_of_safety": -0.20},
        "risk_inputs": {"receivables_vs_revenue_gap": 0.02},
    })
    self.assertEqual(scorecard["valuation"]["score"], 2)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest python_tools.tests.test_fundamental_analyzer_metrics python_tools.tests.test_fundamental_analyzer_scoring python_tools.tests.test_fundamental_analyzer_formatters -v`
Expected: FAIL because the analysis modules do not exist.

- [ ] **Step 3: Implement normalized metrics and valuation helpers**

```python
def build_analysis_metrics(bundle: dict[str, Any]) -> dict[str, Any]:
    income = bundle["income"]
    cashflow = bundle["cashflow"]
    balancesheet = bundle["balancesheet"]
    fina_indicator = bundle["fina_indicator"]
    current_income = income.iloc[0]
    current_cashflow = cashflow.iloc[0]
    current_balance = balancesheet.iloc[0]
    current_indicator = fina_indicator.iloc[0]
    return {
        "financial_quality": {
            "cash_conversion_ratio": safe_div(current_cashflow.get("n_cashflow_act"), current_income.get("n_income")),
            "debt_to_asset": safe_div(current_balance.get("total_liab"), current_balance.get("total_assets")),
        },
        "profitability": {
            "roe": to_float(current_indicator.get("roe")),
            "gross_margin": to_float(current_indicator.get("grossprofit_margin")),
        },
        "growth": {
            "revenue_growth_trend": summarize_growth_series(income["revenue"]),
            "net_income_growth_trend": summarize_growth_series(income["n_income"]),
        },
        "valuation": build_valuation_inputs(bundle),
        "peer_comparison": build_peer_summary(bundle),
    }
```

- [ ] **Step 4: Implement scorecard and risk flags**

```python
def build_scorecard(analysis_inputs: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, str]]]:
    risk_flags: list[dict[str, str]] = []
    valuation_score = 2 if analysis_inputs["valuation"]["relative_valuation"] == "expensive" else 4
    if analysis_inputs["financial_quality"]["cash_conversion_ratio"] < 0.8:
      risk_flags.append({
          "severity": "high",
          "title": "经营现金流弱于净利润",
          "detail": "经营现金流与净利润匹配度偏弱，利润质量需要警惕。"
      })
    scorecard = {
        "financialQuality": {"score": 5, "reason": "现金流和负债结构健康"},
        "profitability": {"score": 5, "reason": "ROE和毛利率长期领先"},
        "growth": {"score": 4, "reason": "增长稳健但增速放缓"},
        "valuation": {"score": valuation_score, "reason": "当前估值相对同行偏贵"},
        "risk": {"score": 4, "reason": "存在估值风险，财务红旗较少"},
        "overall": {"score": 4, "reason": "基本面扎实，但买点要求更高"},
    }
    return scorecard, risk_flags
```

- [ ] **Step 5: Implement the formatter and router**

```python
def run_fundamental_analyzer_tool(
    req: FundamentalAnalyzerToolRequest,
    resolver: FundamentalAnalyzerResolver | None = None,
    data_client: FundamentalAnalyzerDataClient | None = None,
) -> FundamentalAnalyzerToolResponsePayload:
    resolver = resolver or FundamentalAnalyzerResolver()
    data_client = data_client or FundamentalAnalyzerDataClient()
    company = resolver.resolve(req.query, req.market)
    bundle = data_client.fetch_company_bundle(company)
    metrics = build_analysis_metrics(bundle)
    scorecard, risk_flags = build_scorecard(metrics)
    return format_fundamental_analyzer_result(
        company=company,
        bundle=bundle,
        metrics=metrics,
        scorecard=scorecard,
        risk_flags=risk_flags,
    )
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `python3 -m unittest python_tools.tests.test_fundamental_analyzer_metrics python_tools.tests.test_fundamental_analyzer_scoring python_tools.tests.test_fundamental_analyzer_formatters python_tools.tests.test_fundamental_analyzer_router -v`
Expected: PASS with success, partial degradation, and structured failure behavior covered.

## Task 6: Packaging, Scripts, And Docs

**Files:**
- Modify: `scripts/build-python-tools.sh`
- Create: `scripts/fundamental-analyzer-sidecar-smoke.mjs`
- Modify: `package.json`
- Modify: `README.md`
- Create: `docs/superpowers/smoke/2026-04-15-fundamental-analyzer-sidecar-smoke.md`

- [ ] **Step 1: Write the failing smoke and packaging expectations**

```bash
npm run smoke:fundamental
```

Expected: FAIL because no smoke script exists yet.

```bash
npm run build:python-tools
```

Expected: FAIL or omit the fundamental analyzer dependencies because `tushare` is not validated or bundled.

- [ ] **Step 2: Add build-time dependency validation**

```bash
missing = [name for name in ("akshare", "pandas", "tushare") if importlib.util.find_spec(name) is None]
```

```bash
pyinstaller \
  --noconfirm \
  --clean \
  --onefile \
  --name financechat-tools \
  --distpath "$DIST_DIR" \
  --workpath "$WORK_DIR" \
  --specpath "$SPEC_DIR" \
  --paths "$ROOT_DIR" \
  --collect-all akshare \
  --collect-all pandas \
  --collect-all tushare \
  "$ROOT_DIR/python_tools/main.py"
```

- [ ] **Step 3: Add the smoke script and npm entry**

```json
"scripts": {
  "smoke:fundamental": "node scripts/fundamental-analyzer-sidecar-smoke.mjs"
}
```

```js
const response = await fetch(`${baseUrl}/tools/fundamental-analyzer`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ query: process.env.FUNDAMENTAL_SMOKE_QUERY ?? "贵州茅台" })
});
```

- [ ] **Step 4: Document `TUSHARE_TOKEN` and smoke workflow**

````md
## Fundamental Analyzer Sidecar

Set `TUSHARE_TOKEN` before starting the Python sidecar:

```bash
export TUSHARE_TOKEN="real_tushare_token"
python3 python_tools/main.py --host 127.0.0.1 --port 8877
FINANCECHAT_TOOLS_BASE_URL=http://127.0.0.1:8877 npm run smoke:fundamental
```
````

- [ ] **Step 5: Run the packaging and smoke checks**

Run: `npm run build:python-tools`
Expected: PASS and create `python_tools_dist/financechat-tools`.

Run: `env | rg '^TUSHARE_TOKEN=' && FINANCECHAT_TOOLS_BASE_URL=http://127.0.0.1:8877 npm run smoke:fundamental`
Expected: PASS with either a full structured result or a documented partial-degradation path that still proves the route and provider strategy are working.

## Task 7: Full Verification And Regression Sweep

**Files:**
- Modify only if a verification gap forces a targeted fix

- [ ] **Step 1: Run the TypeScript regression suite**

Run: `npm run lint && npm test -- tests/toolRegistry.test.ts tests/fundamentalAnalyzerToolsClient.test.ts tests/chatService.test.ts tests/weatherToolsClient.test.ts tests/akshareToolsClient.test.ts`
Expected: PASS with no new TypeScript errors and no weather or AkShare regressions.

- [ ] **Step 2: Run the Python regression suite**

Run: `python3 -m unittest discover -s python_tools/tests -v`
Expected: PASS including the new fundamental analyzer coverage and the existing server, weather, and AkShare tests.

- [ ] **Step 3: Run the dev-sidecar smoke**

Run: `env | rg '^TUSHARE_TOKEN=' && python3 python_tools/main.py --host 127.0.0.1 --port 8877`
Expected: Sidecar starts and reports `financechat-tools listening on http://127.0.0.1:8877`.

Run: `FINANCECHAT_TOOLS_BASE_URL=http://127.0.0.1:8877 npm run smoke:fundamental`
Expected: PASS with `health` responding and `/tools/fundamental-analyzer` returning structured JSON.

- [ ] **Step 4: Run the packaged-sidecar smoke**

Run: `env | rg '^TUSHARE_TOKEN=' && ./python_tools_dist/financechat-tools --host 127.0.0.1 --port 8878`
Expected: Frozen sidecar starts successfully.

Run: `FINANCECHAT_TOOLS_BASE_URL=http://127.0.0.1:8878 npm run smoke:fundamental`
Expected: PASS or structured provider degradation, but no process crash or malformed payload.

- [ ] **Step 5: Verify the acceptance criteria against the spec**

Checklist:

- [ ] Tool name and contract match the spec.
- [ ] `cn_stock` is implemented and explicit unsupported markets fail clearly.
- [ ] Tushare-first and AkShare-fallback behavior is observable in code and output.
- [ ] Structured partial degradation works.
- [ ] Weather and AkShare remain healthy.
- [ ] Dev and packaged smoke verification evidence exists.
