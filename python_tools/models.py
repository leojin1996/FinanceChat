"""Request/response shapes aligned with TypeScript tool contracts."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal, TypedDict


class ToolErrorPayload(TypedDict, total=False):
    code: str
    message: str
    details: dict[str, Any]


class WeatherToolErrorPayload(ToolErrorPayload):
    pass


class WeatherResolvedLocationPayload(TypedDict, total=False):
    city: str
    region: str
    country: str
    latitude: float
    longitude: float
    timezone: str
    source: Literal["user-input", "ip-geolocation"]


class WeatherCurrentPayload(TypedDict, total=False):
    temperatureC: float
    apparentTemperatureC: float
    weatherCode: int
    windSpeedKph: float
    isDay: bool


class WeatherForecastDayPayload(TypedDict, total=False):
    date: str
    weatherCode: int
    tempMinC: float
    tempMaxC: float
    precipitationProbabilityMax: float


class WeatherAirQualityPayload(TypedDict, total=False):
    aqi: float
    pm2_5: float
    pm10: float
    category: str


class WeatherToolResultPayload(TypedDict, total=False):
    resolvedLocation: WeatherResolvedLocationPayload
    current: WeatherCurrentPayload
    forecast: list[WeatherForecastDayPayload]
    airQuality: WeatherAirQualityPayload


class WeatherToolOkResponse(TypedDict):
    ok: Literal[True]
    result: WeatherToolResultPayload


class WeatherToolErrResponse(TypedDict):
    ok: Literal[False]
    error: WeatherToolErrorPayload


WeatherToolResponsePayload = WeatherToolOkResponse | WeatherToolErrResponse


class AkshareToolErrorPayload(ToolErrorPayload):
    pass


class AkshareToolTimeRangePayload(TypedDict, total=False):
    startDate: str
    endDate: str
    period: str


class AkshareToolRowPayload(TypedDict, total=False):
    pass


class AkshareToolResultPayload(TypedDict, total=False):
    summary: str
    market: str
    action: str
    resolvedQuery: str
    upstream: str
    columns: list[str]
    rows: list[dict[str, Any]]
    rowCount: int
    sampled: bool
    timeRange: AkshareToolTimeRangePayload
    notes: list[str]


class AkshareToolOkResponse(TypedDict):
    ok: Literal[True]
    result: AkshareToolResultPayload


class AkshareToolErrResponse(TypedDict):
    ok: Literal[False]
    error: AkshareToolErrorPayload


AkshareToolResponsePayload = AkshareToolOkResponse | AkshareToolErrResponse


class FundamentalAnalyzerToolErrorPayload(ToolErrorPayload):
    pass


class FundamentalAnalyzerResolvedCompanyPayload(TypedDict, total=False):
    name: str
    code: str
    tsCode: str
    exchange: str
    industry: str


class FundamentalAnalyzerScorePayload(TypedDict):
    score: Literal[1, 2, 3, 4, 5]
    reason: str


class FundamentalAnalyzerRiskFlagPayload(TypedDict):
    severity: Literal["low", "medium", "high"]
    title: str
    detail: str


class FundamentalAnalyzerConclusionPayload(TypedDict):
    oneLineVerdict: str
    highlights: list[str]
    coreRisks: list[str]
    watchItems: list[str]


class FundamentalAnalyzerToolResultPayload(TypedDict, total=False):
    summary: str
    market: str
    analysisVersion: str
    resolvedCompany: FundamentalAnalyzerResolvedCompanyPayload
    sourceBreakdown: dict[str, str]
    companyProfile: dict[str, Any]
    scorecard: dict[str, FundamentalAnalyzerScorePayload]
    financialQuality: dict[str, Any]
    profitability: dict[str, Any]
    growth: dict[str, Any]
    valuation: dict[str, Any]
    peerComparison: dict[str, Any]
    riskFlags: list[FundamentalAnalyzerRiskFlagPayload]
    conclusion: FundamentalAnalyzerConclusionPayload
    notes: list[str]


class FundamentalAnalyzerToolOkResponse(TypedDict):
    ok: Literal[True]
    result: FundamentalAnalyzerToolResultPayload


class FundamentalAnalyzerToolErrResponse(TypedDict):
    ok: Literal[False]
    error: FundamentalAnalyzerToolErrorPayload


FundamentalAnalyzerToolResponsePayload = FundamentalAnalyzerToolOkResponse | FundamentalAnalyzerToolErrResponse


class NewsAggregatorToolErrorPayload(ToolErrorPayload):
    pass


class NewsAggregatorSentimentOverviewPayload(TypedDict):
    positive: int
    negative: int
    neutral: int
    temperature: str


class NewsAggregatorEventPayload(TypedDict, total=False):
    title: str
    url: str
    source: str
    content: str
    publishedDate: str
    sentiment: str
    score: float


class NewsAggregatorToolResultPayload(TypedDict, total=False):
    summary: str
    query: str
    scope: str
    days: int
    sentimentOverview: NewsAggregatorSentimentOverviewPayload
    coreEvents: list[NewsAggregatorEventPayload]
    storylines: list[str]
    watchItems: list[str]
    sourcesUsed: list[str]
    notes: list[str]


class NewsAggregatorToolOkResponse(TypedDict):
    ok: Literal[True]
    result: NewsAggregatorToolResultPayload


class NewsAggregatorToolErrResponse(TypedDict):
    ok: Literal[False]
    error: NewsAggregatorToolErrorPayload


NewsAggregatorToolResponsePayload = NewsAggregatorToolOkResponse | NewsAggregatorToolErrResponse


class WebSearchToolErrorPayload(ToolErrorPayload):
    pass


class WebSearchResultItemPayload(TypedDict, total=False):
    title: str
    url: str
    content: str


class WebSearchToolResultPayload(TypedDict, total=False):
    summary: str
    query: str
    topic: str
    results: list[WebSearchResultItemPayload]
    sourcesUsed: list[str]
    notes: list[str]


class WebSearchToolOkResponse(TypedDict):
    ok: Literal[True]
    result: WebSearchToolResultPayload


class WebSearchToolErrResponse(TypedDict):
    ok: Literal[False]
    error: WebSearchToolErrorPayload


WebSearchToolResponsePayload = WebSearchToolOkResponse | WebSearchToolErrResponse


@dataclass
class WeatherToolRequest:
    locationQuery: str = ""
    useIpLocation: bool = False
    days: int = 3
    includeLifestyleAdvice: bool = True

    @staticmethod
    def from_json(data: Any) -> WeatherToolRequest | None:
        if not isinstance(data, dict):
            return None
        lq = data.get("locationQuery", "")
        uil = data.get("useIpLocation", False)
        days_raw = data.get("days", 3)
        advice = data.get("includeLifestyleAdvice", True)
        if not isinstance(lq, str):
            return None
        if not isinstance(uil, bool):
            return None
        if isinstance(days_raw, bool) or days_raw is None:
            return None
        if isinstance(days_raw, float):
            if not days_raw.is_integer():
                return None
            days = int(days_raw)
        elif isinstance(days_raw, int):
            days = days_raw
        else:
            return None
        if not isinstance(advice, bool):
            return None
        return WeatherToolRequest(
            locationQuery=lq.strip(),
            useIpLocation=uil,
            days=days,
            includeLifestyleAdvice=advice,
        )


def _normalize_compact_date(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    digits = re.sub(r"\D", "", value)
    if not digits:
        return ""
    if len(digits) != 8:
        return None
    return digits


@dataclass
class AkshareToolRequest:
    market: str = "stock"
    action: str = "quote"
    query: str = ""
    startDate: str = ""
    endDate: str = ""
    period: str = "daily"
    adjust: str = "none"
    reportType: str = "balance_sheet"
    limit: int = 10

    @staticmethod
    def from_json(data: Any) -> AkshareToolRequest | None:
        if not isinstance(data, dict):
            return None
        market = data.get("market", "stock")
        action = data.get("action", "quote")
        query = data.get("query", "")
        start_date = _normalize_compact_date(data.get("startDate", ""))
        end_date = _normalize_compact_date(data.get("endDate", ""))
        period = data.get("period", "daily")
        adjust = data.get("adjust", "none")
        report_type = data.get("reportType", "balance_sheet")
        limit_raw = data.get("limit", 10)
        if not isinstance(market, str) or not isinstance(action, str):
            return None
        if not isinstance(query, str):
            return None
        if start_date is None or end_date is None:
            return None
        if not isinstance(period, str) or not isinstance(adjust, str) or not isinstance(report_type, str):
            return None
        if isinstance(limit_raw, bool) or not isinstance(limit_raw, int):
            return None
        return AkshareToolRequest(
            market=market.strip() or "stock",
            action=action.strip() or "quote",
            query=query.strip(),
            startDate=start_date,
            endDate=end_date,
            period=period.strip() or "daily",
            adjust=adjust.strip() or "none",
            reportType=report_type.strip() or "balance_sheet",
            limit=clamp_limit(limit_raw),
        )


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
        return FundamentalAnalyzerToolRequest(
            query=query.strip(),
            market=market.strip() or "cn_stock",
        )


@dataclass
class NewsAggregatorToolRequest:
    query: str = ""
    scope: str = "topic"
    days: int = 7
    limit: int = 10

    @staticmethod
    def from_json(data: Any) -> NewsAggregatorToolRequest | None:
        if not isinstance(data, dict):
            return None
        query = data.get("query", "")
        scope = data.get("scope", "topic")
        days_raw = data.get("days", 7)
        limit_raw = data.get("limit", 10)
        if not isinstance(query, str) or not query.strip():
            return None
        if not isinstance(scope, str):
            return None
        if isinstance(days_raw, bool) or not isinstance(days_raw, int):
            return None
        if isinstance(limit_raw, bool) or not isinstance(limit_raw, int):
            return None
        normalized_scope = scope.strip() or "topic"
        if normalized_scope not in {"stock", "sector", "market", "topic"}:
            normalized_scope = "topic"
        return NewsAggregatorToolRequest(
            query=query.strip(),
            scope=normalized_scope,
            days=clamp_news_days(days_raw),
            limit=clamp_news_limit(limit_raw),
        )


@dataclass
class WebSearchToolRequest:
    query: str = ""
    topic: str = "general"
    limit: int = 8

    @staticmethod
    def from_json(data: Any) -> WebSearchToolRequest | None:
        if not isinstance(data, dict):
            return None
        query = data.get("query", "")
        topic = data.get("topic", "general")
        limit_raw = data.get("limit", 8)
        if not isinstance(query, str) or not query.strip():
            return None
        if not isinstance(topic, str):
            return None
        if isinstance(limit_raw, bool) or not isinstance(limit_raw, int):
            return None
        normalized_topic = topic.strip() or "general"
        if normalized_topic not in {"general", "finance"}:
            normalized_topic = "general"
        return WebSearchToolRequest(
            query=query.strip(),
            topic=normalized_topic,
            limit=clamp_web_limit(limit_raw),
        )


def clamp_days(days: int) -> int:
    return max(1, min(5, days))


def clamp_limit(limit: int) -> int:
    return max(1, min(50, limit))


def clamp_news_days(days: int) -> int:
    return max(1, min(30, days))


def clamp_news_limit(limit: int) -> int:
    return max(1, min(20, limit))


def clamp_web_limit(limit: int) -> int:
    return max(1, min(20, limit))


def err_response(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {"ok": False, "error": {"code": code, "message": message}}
    if details is not None:
        payload["error"]["details"] = details
    return payload


def ok_response(result: WeatherToolResultPayload) -> WeatherToolOkResponse:
    return {"ok": True, "result": result}


def akshare_ok_response(result: AkshareToolResultPayload) -> AkshareToolOkResponse:
    return {"ok": True, "result": result}


def news_aggregator_ok_response(result: NewsAggregatorToolResultPayload) -> NewsAggregatorToolOkResponse:
    return {"ok": True, "result": result}


def web_search_ok_response(result: WebSearchToolResultPayload) -> WebSearchToolOkResponse:
    return {"ok": True, "result": result}
