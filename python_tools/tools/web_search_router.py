"""Tavily-backed general web search (topic=general or finance)."""

from __future__ import annotations

import json
import os
import ssl
import urllib.error
import urllib.request
from typing import Any

from python_tools.models import (
    WebSearchToolRequest,
    WebSearchToolResponsePayload,
    err_response,
    web_search_ok_response,
)

TAVILY_SEARCH_URL = "https://api.tavily.com/search"


class TavilyWebSearchClient:
    def __init__(self, api_key: str, timeout: float = 12.0) -> None:
        self._api_key = api_key
        self._timeout = timeout

    def search(self, *, query: str, topic: str, limit: int) -> dict[str, Any]:
        body = json.dumps(
            {
                "query": query,
                "topic": topic,
                "search_depth": "basic",
                "max_results": limit,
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
                "User-Agent": "FinanceChat-WebSearch/0.1",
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


def _map_result_items(raw_results: list[Any], limit: int) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for item in raw_results[:limit]:
        if not isinstance(item, dict):
            continue
        title = item.get("title", "")
        url = item.get("url", "")
        content = item.get("content", "")
        if not isinstance(title, str):
            title = str(title)
        if not isinstance(url, str):
            url = str(url)
        if not isinstance(content, str):
            content = str(content)
        out.append({"title": title.strip() or "(no title)", "url": url.strip(), "content": content.strip()})
    return out


def _build_summary(query: str, items: list[dict[str, Any]]) -> str:
    if not items:
        return f"未检索到与「{query}」相关的网页摘要。"
    titles = [it["title"] for it in items[:5]]
    return f"「{query}」检索到 {len(items)} 条结果，主要包括：{'；'.join(titles)}。"


def _map_tavily_payload(req: WebSearchToolRequest, payload: dict[str, Any]) -> dict[str, Any]:
    raw_results = payload.get("results", [])
    results_list = raw_results if isinstance(raw_results, list) else []
    items = _map_result_items(results_list, req.limit)
    return {
        "summary": _build_summary(req.query, items),
        "query": req.query,
        "topic": req.topic,
        "results": items,
        "sourcesUsed": ["Tavily"],
        "notes": [
            "General web search via Tavily (not the specialized financial news aggregator tool).",
            "Snippets are machine summaries; verify critical facts at the source.",
        ],
    }


def _map_upstream_error(exc: Exception) -> WebSearchToolResponsePayload:
    if isinstance(exc, urllib.error.HTTPError):
        return err_response(
            "web_search_tavily_http_error",
            f"Tavily returned HTTP {exc.code}.",
        )
    if isinstance(exc, urllib.error.URLError):
        return err_response(
            "web_search_tavily_network_error",
            f"Tavily request failed: {exc.reason}.",
        )
    if isinstance(exc, (json.JSONDecodeError, ValueError)):
        return err_response(
            "web_search_tavily_invalid_response",
            "Tavily returned an invalid response.",
        )
    return err_response(
        "web_search_unknown_error",
        str(exc) or "Web search failed.",
    )


def run_web_search_tool(
    req: WebSearchToolRequest,
    *,
    tavily_client: Any | None = None,
    api_key: str | None = None,
) -> WebSearchToolResponsePayload:
    resolved_key = (api_key if api_key is not None else os.getenv("TAVILY_API_KEY", "")).strip()
    if not resolved_key:
        return err_response(
            "web_search_missing_api_key",
            "TAVILY_API_KEY is required for web search.",
        )

    client = tavily_client or TavilyWebSearchClient(resolved_key)
    try:
        payload = client.search(query=req.query, topic=req.topic, limit=req.limit)
    except Exception as exc:  # noqa: BLE001 - return structured tool errors to Electron.
        return _map_upstream_error(exc)

    return web_search_ok_response(_map_tavily_payload(req, payload))
