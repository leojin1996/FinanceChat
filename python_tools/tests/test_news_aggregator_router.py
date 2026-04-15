"""Router coverage for the Tavily-backed news aggregator."""

from __future__ import annotations

import ssl
import unittest
import urllib.error
from unittest import mock

from python_tools.models import NewsAggregatorToolRequest
from python_tools.tools.news_aggregator_router import TavilyClient, run_news_aggregator_tool


class FakeTavilyClient:
    def __init__(self, payload: dict) -> None:
        self.payload = payload
        self.calls: list[dict] = []

    def search(self, *, query: str, days: int, limit: int) -> dict:
        self.calls.append({"query": query, "days": days, "limit": limit})
        return self.payload


class TestNewsAggregatorRouter(unittest.TestCase):
    def test_maps_tavily_news_into_structured_report(self) -> None:
        client = FakeTavilyClient(
            {
                "results": [
                    {
                        "title": "贵州茅台业绩增长超预期",
                        "url": "https://example.com/a",
                        "content": "贵州茅台利润增长，市场关注渠道价格。",
                        "published_date": "2026-04-15",
                        "score": 0.93,
                    },
                    {
                        "title": "贵州茅台召开股东大会",
                        "url": "https://example.com/b",
                        "content": "公司发布经营情况说明。",
                        "published_date": "2026-04-14",
                        "score": 0.75,
                    },
                ]
            }
        )

        result = run_news_aggregator_tool(
            NewsAggregatorToolRequest(query="贵州茅台", scope="stock", days=3, limit=10),
            tavily_client=client,
            api_key="test-key",
        )

        self.assertTrue(result["ok"])
        self.assertEqual(client.calls, [{"query": "贵州茅台 股票 股价 公告 财报 最新消息 财经", "days": 3, "limit": 10}])
        self.assertEqual(result["result"]["query"], "贵州茅台")
        self.assertEqual(result["result"]["sentimentOverview"]["positive"], 1)
        self.assertEqual(result["result"]["sentimentOverview"]["neutral"], 1)
        self.assertEqual(result["result"]["coreEvents"][0]["source"], "example.com")
        self.assertIn("Tavily", result["result"]["sourcesUsed"])

    def test_missing_api_key_returns_structured_error(self) -> None:
        result = run_news_aggregator_tool(
            NewsAggregatorToolRequest(query="贵州茅台", scope="stock", days=3, limit=10),
            api_key="",
        )

        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "news_aggregator_missing_api_key")


class TestTavilyClient(unittest.TestCase):
    def test_retries_with_insecure_ssl_when_cert_chain_invalid(self) -> None:
        class DummyResponse:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def __enter__(self) -> "DummyResponse":
                return self

            def __exit__(self, exc_type, exc, tb) -> bool:
                return False

            def read(self) -> bytes:
                return self._body

        first_opener = mock.Mock()
        second_opener = mock.Mock()
        cert_err = ssl.SSLCertVerificationError(1, "certificate verify failed")
        first_opener.open.side_effect = urllib.error.URLError(cert_err)
        second_opener.open.return_value = DummyResponse(b'{"results":[]}')

        with mock.patch("urllib.request.build_opener", side_effect=[first_opener, second_opener]):
            data = TavilyClient("test-key").search(query="贵州茅台", days=3, limit=5)

        self.assertEqual(data, {"results": []})
        self.assertEqual(first_opener.open.call_count, 1)
        self.assertEqual(second_opener.open.call_count, 1)


if __name__ == "__main__":
    unittest.main()
