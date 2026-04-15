"""Tavily-backed financial news aggregation router."""

from __future__ import annotations

import json
import os
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from python_tools.models import (
    NewsAggregatorToolRequest,
    NewsAggregatorToolResponsePayload,
    err_response,
    news_aggregator_ok_response,
)

TAVILY_SEARCH_URL = "https://api.tavily.com/search"

STRONG_POSITIVE = ("超预期", "大幅增长", "重大突破", "获批", "中标", "创新高", "上调", "beat", "surge")
WEAK_POSITIVE = ("增长", "改善", "优化", "合作", "布局", "回购", "增持", "growth", "gain", "upgrade")
STRONG_NEGATIVE = ("暴雷", "造假", "退市", "处罚", "大幅亏损", "调查", "崩盘", "fraud", "delist", "plunge")
WEAK_NEGATIVE = ("下滑", "减少", "推迟", "不确定", "亏损", "减持", "下调", "decline", "loss", "delay", "downgrade")

SCOPE_QUERY_SUFFIX = {
    "stock": "股票 股价 公告 财报 最新消息 财经",
    "sector": "板块 行业 政策 产业链 最新消息 财经",
    "market": "市场 A股 宏观 政策 资金面 最新消息 财经",
    "topic": "财经 金融 市场 最新消息",
}


class TavilyClient:
    def __init__(self, api_key: str, timeout: float = 12.0) -> None:
        self._api_key = api_key
        self._timeout = timeout

    def search(self, *, query: str, days: int, limit: int) -> dict[str, Any]:
        body = json.dumps(
            {
                "query": query,
                "topic": "news",
                "search_depth": "basic",
                "max_results": limit,
                "days": days,
            },
            ensure_ascii=False,
        ).encode("utf-8")
        request = urllib.request.Request(
            TAVILY_SEARCH_URL,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
                "User-Agent": "FinanceChat-NewsAggregator/0.1",
            },
        )
        raw = self._open_json_request(request)
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError("Tavily returned a non-object JSON payload.")
        return payload

    def _open_json_request(self, request: urllib.request.Request) -> str:
        default_client = urllib.request.build_opener()
        try:
            with default_client.open(request, timeout=self._timeout) as response:
                return response.read().decode("utf-8")
        except urllib.error.URLError as exc:
            if not isinstance(exc.reason, ssl.SSLCertVerificationError):
                raise
            insecure_ssl = ssl._create_unverified_context()
            insecure_client = urllib.request.build_opener(urllib.request.HTTPSHandler(context=insecure_ssl))
            with insecure_client.open(request, timeout=self._timeout) as response:
                return response.read().decode("utf-8")


def _compact_text(value: Any, limit: int = 260) -> str:
    if not isinstance(value, str):
        return ""
    compact = re.sub(r"\s+", " ", value).strip()
    return compact[:limit]


def _source_from_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    return parsed.netloc or "unknown"


def _score_sentiment(title: str, content: str) -> str:
    text = f"{title} {content}".lower()
    if any(word.lower() in text for word in STRONG_POSITIVE):
        return "强利好"
    if any(word.lower() in text for word in STRONG_NEGATIVE):
        return "强利空"
    if any(word.lower() in text for word in WEAK_POSITIVE):
        return "弱利好"
    if any(word.lower() in text for word in WEAK_NEGATIVE):
        return "弱利空"
    return "中性"


def _temperature(positive: int, negative: int, neutral: int) -> str:
    total = positive + negative + neutral
    if total == 0:
        return "中性"
    spread = positive - negative
    ratio = spread / total
    if ratio >= 0.7:
        return "极度乐观"
    if ratio >= 0.35:
        return "乐观"
    if ratio >= 0.15:
        return "偏多"
    if ratio <= -0.7:
        return "极度恐慌"
    if ratio <= -0.35:
        return "恐慌"
    if ratio <= -0.15:
        return "偏空"
    return "中性"


def _event_key(item: dict[str, Any]) -> str:
    url = item.get("url")
    if isinstance(url, str) and url.strip():
        return url.strip().lower()
    title = item.get("title")
    return _compact_text(title, 120).lower()


def _map_events(results: list[Any], limit: int) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in results:
        if not isinstance(item, dict):
            continue
        key = _event_key(item)
        if not key or key in seen:
            continue
        seen.add(key)
        title = _compact_text(item.get("title"), 180)
        url = _compact_text(item.get("url"), 500)
        content = _compact_text(item.get("content"))
        if not title or not url:
            continue
        event: dict[str, Any] = {
            "title": title,
            "url": url,
            "source": _source_from_url(url),
            "content": content,
            "sentiment": _score_sentiment(title, content),
        }
        published_date = item.get("published_date") or item.get("publishedDate")
        if isinstance(published_date, str) and published_date.strip():
            event["publishedDate"] = published_date.strip()
        score = item.get("score")
        if isinstance(score, (int, float)) and not isinstance(score, bool):
            event["score"] = float(score)
        events.append(event)
        if len(events) >= limit:
            break
    return events


def _build_storylines(query: str, events: list[dict[str, Any]]) -> list[str]:
    if not events:
        return [f"{query} 近期未检索到足够新闻，无法形成清晰主线。"]
    titles = [event["title"] for event in events[:3]]
    return [f"{query} 近期核心报道集中在：{'；'.join(titles)}"]


def _build_watch_items(query: str, events: list[dict[str, Any]]) -> list[str]:
    if not events:
        return [f"继续跟踪 {query} 是否出现新增权威报道或公告。"]
    return [
        f"关注 {query} 后续是否有公告、监管文件或公司回应验证新闻主线。",
        "情绪判断来自标题和摘要关键词，应结合行情、公告和基本面数据复核。",
    ]


def _build_tavily_query(req: NewsAggregatorToolRequest) -> str:
    suffix = SCOPE_QUERY_SUFFIX.get(req.scope, SCOPE_QUERY_SUFFIX["topic"])
    return f"{req.query} {suffix}".strip()


def _map_tavily_payload(req: NewsAggregatorToolRequest, payload: dict[str, Any]) -> dict[str, Any]:
    raw_results = payload.get("results", [])
    results = raw_results if isinstance(raw_results, list) else []
    events = _map_events(results, req.limit)
    positive = sum(1 for event in events if event["sentiment"] in {"强利好", "弱利好"})
    negative = sum(1 for event in events if event["sentiment"] in {"强利空", "弱利空"})
    neutral = sum(1 for event in events if event["sentiment"] == "中性")
    temperature = _temperature(positive, negative, neutral)
    summary = f"{req.query} 近 {req.days} 天聚合到 {len(events)} 条新闻，情绪温度：{temperature}。"
    return {
        "summary": summary,
        "query": req.query,
        "scope": req.scope,
        "days": req.days,
        "sentimentOverview": {
            "positive": positive,
            "negative": negative,
            "neutral": neutral,
            "temperature": temperature,
        },
        "coreEvents": events,
        "storylines": _build_storylines(req.query, events),
        "watchItems": _build_watch_items(req.query, events),
        "sourcesUsed": ["Tavily"],
        "notes": ["Tavily news search is the only source used in v1.", "Sentiment is keyword-based and not a trading signal."],
    }


def _map_upstream_error(exc: Exception) -> NewsAggregatorToolResponsePayload:
    if isinstance(exc, urllib.error.HTTPError):
        return err_response(
            "news_aggregator_tavily_http_error",
            f"Tavily returned HTTP {exc.code}.",
        )
    if isinstance(exc, urllib.error.URLError):
        return err_response(
            "news_aggregator_tavily_network_error",
            f"Tavily request failed: {exc.reason}.",
        )
    if isinstance(exc, (json.JSONDecodeError, ValueError)):
        return err_response(
            "news_aggregator_tavily_invalid_response",
            "Tavily returned an invalid response.",
        )
    return err_response(
        "news_aggregator_unknown_error",
        str(exc) or "News aggregation failed.",
    )


def run_news_aggregator_tool(
    req: NewsAggregatorToolRequest,
    *,
    tavily_client: Any | None = None,
    api_key: str | None = None,
) -> NewsAggregatorToolResponsePayload:
    resolved_key = (api_key if api_key is not None else os.getenv("TAVILY_API_KEY", "")).strip()
    if not resolved_key:
        return err_response(
            "news_aggregator_missing_api_key",
            "TAVILY_API_KEY is required for Tavily news aggregation.",
        )

    client = tavily_client or TavilyClient(resolved_key)
    try:
        payload = client.search(query=_build_tavily_query(req), days=req.days, limit=req.limit)
    except Exception as exc:  # noqa: BLE001 - return structured tool errors to Electron.
        return _map_upstream_error(exc)

    return news_aggregator_ok_response(_map_tavily_payload(req, payload))
