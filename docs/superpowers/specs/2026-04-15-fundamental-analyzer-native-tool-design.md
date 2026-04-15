# Fundamental Analyzer Native Tool Design

## Overview

FinanceChat already supports native tool calling for weather and AkShare market data through the Electron main process and the Python sidecar. The next finance-oriented capability is a built-in fundamental analysis tool that lets the assistant answer questions such as "帮我做一下贵州茅台的基本面分析" by invoking one structured tool call and then synthesizing the result into a natural-language answer.

The source document `/Users/zefengjin/.cursor/skills/fundamental-analyzer/SKILL.md` is treated as a feature specification only. This design does not load external skills dynamically at runtime.

The first shipped version is a single native tool, `fundamental_analyzer.analyze_company`, that returns structured A-share fundamental analysis. The tool is designed so later versions can expand to Hong Kong stocks, U.S. stocks, and news or announcement enrichment without changing the top-level tool name.

## Goal

Add a built-in native tool that can perform structured A-share fundamental analysis through the same Ollama tool-calling path used by weather and AkShare.

## Non-Goals

This design does not include:

- runtime loading of `.cursor/skills` or generic third-party skills
- direct export of Word or PDF research reports
- autonomous multi-step research workflows beyond one bounded tool call
- support for Hong Kong stocks or U.S. stocks in `v1`
- news, announcement, or研报 enrichment in `v1`
- user-configurable DCF assumptions in `v1`

## Requirements

### Functional requirements

- the assistant must expose a new native tool named `fundamental_analyzer.analyze_company`
- the tool must accept a minimal input shape centered on a single stock query
- the tool must resolve A-share company names and codes
- the tool must return structured sections for company profile, financial quality, profitability, growth, valuation, peer comparison, risk flags, scorecard, and conclusion
- the tool must support partial degradation when non-critical data is missing
- the tool must fail with explicit structured errors when core data is missing or upstream data sources fail

### Product requirements

- the tool must feel similar to weather and AkShare from the model's perspective: one tool call, structured result, assistant synthesis afterward
- `v1` must support A-share single-company analysis only
- analysis must be explainable, with scores accompanied by short reasons rather than opaque numbers
- valuation output must present assumptions and caveats, especially for simplified DCF

### Quality requirements

- weather and AkShare behavior must not regress
- the design must keep provider-specific fetch logic separate from scoring and formatting logic
- the design must be testable at unit, server, and smoke levels
- the sidecar build used for packaged distribution must include the new dependencies and configuration handling

## Product Scope

### Tool shape

- tool name: `fundamental_analyzer.analyze_company`
- input shape:
  - `query: string` required
  - `market?: "cn_stock" | "hk_stock" | "us_stock"` optional, default `cn_stock`

In `v1`, only `cn_stock` is supported. `hk_stock` and `us_stock` should return a structured not-supported error so the contract can remain stable while implementation expands later.

### Output shape

Successful responses return `ok: true` with a `result` object containing:

- `summary`
- `market`
- `analysisVersion`
- `resolvedCompany`
- `sourceBreakdown`
- `companyProfile`
- `scorecard`
- `financialQuality`
- `profitability`
- `growth`
- `valuation`
- `peerComparison`
- `riskFlags`
- `conclusion`
- `notes`

Failed responses return `ok: false` with:

- `error.code`
- `error.message`
- optional `error.details`

### `v1` analysis depth

`v1` includes:

- company profile
- financial quality
- profitability analysis
- growth analysis
- peer comparison
- simplified DCF
- relative valuation summary
- risk flags
- scorecard
- final conclusion

`v1` does not include:

- multi-company basket analysis
- news, announcement, or event enrichment
- formal document generation
- user-defined discount rates or terminal growth inputs

## Provider Strategy

### Why not rely on AkShare alone

AkShare is already integrated in the current sidecar and remains valuable for market snapshots, quotes, and broad market coverage. However, for A-share fundamental analysis, a provider that offers more stable structured financial endpoints is preferred.

`v1` therefore uses a layered provider strategy:

- **Primary provider for A-share fundamentals:** Tushare Pro
- **Fallback provider for A-share fundamentals:** AkShare
- **Supplemental snapshot-style data:** AkShare where needed

This choice is based on the typical stability and structure of Tushare Pro endpoints such as:

- `stock_basic`
- `daily_basic`
- `income`
- `balancesheet`
- `cashflow`
- `fina_indicator`

AkShare remains useful as:

- a fallback when Tushare data is temporarily unavailable
- a supplemental source for data not conveniently exposed through the chosen Tushare path
- an already integrated dependency for related finance tooling in the project

### Provider usage rules

- company resolution, company basics, financial statements, financial indicators, and valuation inputs should prefer Tushare Pro
- if Tushare transport fails, returns empty results, or lacks a non-critical field, the tool may fall back to AkShare for the affected subsection
- the response must include a `sourceBreakdown` or equivalent notes indicating which sections came from Tushare Pro and which came from AkShare
- mixed-provider analysis must avoid silently combining incompatible fields without explanation

### Configuration

The sidecar must support a Tushare Pro token through configuration such as:

- `TUSHARE_TOKEN`

If the token is missing, invalid, or unusable, the tool should:

- attempt AkShare fallback for sections that can still be served
- record the limitation in `notes`
- return `fundamental_analyzer_insufficient_data` only if the remaining data cannot support a credible analysis

## Shared Contract Design

### Arguments

`FundamentalAnalyzerToolArguments`:

- `query: string`
- `market?: "cn_stock" | "hk_stock" | "us_stock"`

Defaults:

- `market = "cn_stock"`

Argument normalization:

- trim whitespace from `query`
- reject empty `query`
- normalize missing or invalid `market` to `cn_stock` only when the input is omitted; unsupported explicit markets should fail clearly

### Success result shape

`FundamentalAnalyzerToolResponse` success payload:

- `summary: string`
- `market: "cn_stock" | "hk_stock" | "us_stock"`
- `analysisVersion: string`
- `resolvedCompany:`
  - `name: string`
  - `code: string`
  - `tsCode?: string`
  - `exchange?: string`
  - `industry?: string`
- `sourceBreakdown:`
  - section-to-provider mapping such as `companyProfile: "tushare"` or `valuation: "akshare"`
- `companyProfile:`
  - `businessSummary: string`
  - `industryPosition?: string`
  - `businessModel?: string`
  - `competitiveMoats?: string[]`
- `scorecard:`
  - `financialQuality`
  - `profitability`
  - `growth`
  - `valuation`
  - `risk`
  - `overall`
  - each item contains `score: 1..5` and `reason: string`
- `financialQuality:`
  - key metrics and narrative judgments for cash conversion, leverage, free cash flow, receivables, inventory, and balance-sheet quality
- `profitability:`
  - margin trends, ROE, ROIC, and a short DuPont-style explanation when data allows
- `growth:`
  - revenue, net income, and attributable profit trend summaries over recent periods
- `valuation:`
  - current valuation multiples
  - relative valuation judgment
  - simplified DCF output
  - valuation range
  - margin-of-safety statement
  - assumptions and caveats
- `peerComparison:`
  - selected peers
  - compared metrics
  - ranking or relative-position summary
- `riskFlags:`
  - array of objects with `severity`, `title`, and `detail`
- `conclusion:`
  - `oneLineVerdict`
  - `highlights`
  - `coreRisks`
  - `watchItems`
- `notes?: string[]`

### Error codes

- `fundamental_analyzer_invalid_arguments`
- `fundamental_analyzer_market_not_supported`
- `fundamental_analyzer_company_resolution_failed`
- `fundamental_analyzer_company_resolution_ambiguous`
- `fundamental_analyzer_upstream_transport_error`
- `fundamental_analyzer_upstream_empty_result`
- `fundamental_analyzer_insufficient_data`
- `fundamental_analyzer_invalid_response`

## Analysis Rules

### Default windows and assumptions

- quarterly trend window: last 8 quarters when available
- annual lookback window: last 3 to 5 years when available
- peer count: 3 to 5 automatically selected comparable A-share names
- simplified DCF assumptions:
  - conservative growth rate derived from recent historical trend with caps
  - conservative terminal growth rate
  - conservative discount rate appropriate for a broad A-share baseline

Assumptions must be surfaced in valuation notes. They must not be hidden.

### Scoring dimensions

Each dimension is scored from 1 to 5 and must include a short textual reason:

- `financialQuality`
- `profitability`
- `growth`
- `valuation`
- `risk`
- `overall`

`overall` is not a blind arithmetic average. It should weight financial quality, profitability, and risk more heavily than valuation.

### Financial quality signals

The analysis should consider at least:

- operating cash flow versus net income
- free cash flow trend
- debt-to-asset ratio
- receivables growth versus revenue growth
- inventory growth versus revenue growth
- balance-sheet stress indicators

### Profitability signals

The analysis should consider at least:

- gross margin trend
- net margin trend
- ROE trend
- ROIC when available
- stability versus one-period spikes

### Growth signals

The analysis should consider at least:

- revenue growth trend
- net income growth trend
- attributable net income growth trend
- persistence versus volatility

### Valuation rules

The analysis should include:

- current PE, PB, PS, and similar metrics when available
- relative valuation versus peers
- a simplified DCF estimate when enough inputs exist
- a valuation range and safety-margin-style judgment

If DCF inputs are missing, the tool should preserve relative valuation and record DCF unavailability in notes instead of failing the whole analysis.

### Risk flag rules

`v1` should implement structured rule-based flags such as:

- receivables growing materially faster than revenue
- inventory growing materially faster than revenue or turnover worsening
- operating cash flow persistently weaker than net income
- free cash flow persistently negative
- debt-to-asset ratio materially elevated
- goodwill relative to net assets materially elevated when available
- gross margin or net margin materially deteriorating
- ROE persistently declining
- valuation materially rich relative to peers without matching growth support

Each flag should include:

- `severity: "low" | "medium" | "high"`
- `title`
- `detail`

## Degradation Strategy

The tool should degrade gracefully:

- if company-profile detail is incomplete, still return financial and valuation analysis with notes
- if peer selection is weak or sparse, still return single-company analysis and mark peer comparison as limited
- if Tushare is unavailable but AkShare can support key sections, return a partial success with explicit notes
- if core financial statements and indicators are unavailable from both providers, return `fundamental_analyzer_insufficient_data`

The tool must never invent missing figures or pretend unsupported sections were analyzed.

## Architecture

### Electron and shared TypeScript layers

Shared contract changes in `src/shared/types.ts`:

- add `FundamentalAnalyzerToolArguments`
- add `FundamentalAnalyzerToolResponse`

Main-process client:

- add `src/main/services/fundamentalAnalyzerToolsClient.ts`
- this client mirrors the weather and AkShare client pattern
- it posts to `POST /tools/fundamental-analyzer`
- it validates response shape
- it maps timeout, abort, malformed JSON, and transport failures into structured errors

Tool registry:

- extend `src/main/services/toolRegistry.ts`
- register `fundamental_analyzer.analyze_company`
- normalize input arguments
- summarize success and failure results for trace logging

Chat service:

- extend `src/main/services/chatService.ts`
- include the new tool in the native Ollama tool loop
- do not add a heuristic fallback path; this tool should only run when the model explicitly requests it

App bootstrap:

- extend `src/main/index.ts`
- instantiate the new client alongside weather and AkShare clients

### Python sidecar layers

Request and response contracts:

- extend `python_tools/models.py`
- add request parsing, defaults, and response payload types for the fundamental analyzer

Server route:

- extend `python_tools/server.py`
- add `POST /tools/fundamental-analyzer`

Provider and analysis modules:

- `python_tools/tools/fundamental_analyzer_router.py`
  - orchestration entry point
  - coordinates resolution, data fetching, analysis, formatting, and error translation
- `python_tools/tools/fundamental_analyzer_resolvers.py`
  - resolves A-share company names and codes
  - may reuse existing A-share resolver logic without tightly coupling all analysis code to the AkShare market router
- `python_tools/tools/fundamental_analyzer_data.py`
  - provider-facing data acquisition
  - Tushare-first, AkShare-fallback fetching
- `python_tools/tools/fundamental_analyzer_metrics.py`
  - transforms raw provider data into normalized metrics and trends
- `python_tools/tools/fundamental_analyzer_scoring.py`
  - computes scorecard values and risk flags
- `python_tools/tools/fundamental_analyzer_formatters.py`
  - shapes the final structured response payload

### Data flow

1. the model requests `fundamental_analyzer.analyze_company`
2. the Electron tool registry validates and executes the request
3. the client calls `/tools/fundamental-analyzer`
4. the sidecar resolves the company
5. the sidecar fetches provider data using Tushare first and AkShare fallback as needed
6. metrics, trend summaries, valuation outputs, peer comparison, scorecard, and risk flags are computed
7. the structured response is returned to the model
8. the assistant turns that structured output into the user-facing answer

## Testing Strategy

### TypeScript tests

- registry exposes `fundamental_analyzer.analyze_company`
- input normalization trims `query` and defaults `market`
- unsupported markets return the expected structured failure path
- `FundamentalAnalyzerToolsClient` handles:
  - non-200 responses
  - invalid JSON or invalid response shape
  - timeout
  - abort
  - transport failure
- `ChatService` native tool loop executes the new tool and returns a final assistant answer
- weather and AkShare behaviors remain unchanged

### Python unit tests

- request parsing and defaults
- resolver success, ambiguity, and not-found paths
- provider selection and fallback behavior
- metrics and trend calculations
- DCF input calculation and partial-unavailable behavior
- scorecard calculation
- risk-flag triggering rules
- formatter output shape and partial notes
- router success, partial degradation, and structured failures

### Server tests

- `/tools/fundamental-analyzer` returns 200 with structured success payloads
- logical failures return structured `ok: false` payloads
- invalid JSON or invalid arguments return 400
- `/tools/weather` and `/tools/akshare` continue to behave correctly

### Smoke verification

- run the dev sidecar with a valid `TUSHARE_TOKEN`
- run one real A-share fundamental analysis request
- verify the result includes structured sections and source attribution
- verify a degraded path by simulating missing Tushare token or provider failure
- run a packaged-sidecar smoke check to confirm the frozen build includes the required dependencies and configuration path

## Acceptance Criteria

- the assistant can call `fundamental_analyzer.analyze_company` through the native Ollama tool loop
- the tool accepts a stock name or code and returns structured A-share fundamental analysis
- the result includes company profile, financial quality, profitability, growth, valuation, peer comparison, risk flags, scorecard, and conclusion
- the tool uses Tushare Pro as the primary fundamental data source and AkShare as fallback or supplemental source
- partial data loss produces partial analysis with notes instead of silent failure whenever credible analysis is still possible
- missing core data produces explicit structured failure instead of fabricated analysis
- weather and AkShare features do not regress
- both dev and packaged sidecar paths have a minimal real smoke verification story

## Risks and Edge Cases

- Tushare Pro access depends on token configuration and endpoint permissions
- AkShare field names and shapes may drift across versions or upstream sources
- peer auto-selection may be acceptable but not perfectly intelligent in `v1`
- provider data may use different timing or accounting update cadence; source notes must explain mixed-provider output
- simplified DCF should be presented as a rough valuation aid, not a precision guarantee

## Out of Scope Follow-Ups

The following belong to later versions:

- `hk_stock` and `us_stock`
- news, announcement, and event enrichment
- document export
- richer historical valuation percentile models
- user-supplied DCF assumptions
- multi-company portfolio or sector-wide fundamental analysis workflows
