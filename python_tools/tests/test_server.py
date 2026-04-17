"""HTTP server request handling (no live tool network)."""

import json
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch

from python_tools.server import ToolRequestHandler, ToolServer


class TestToolServerPost(unittest.TestCase):
    def test_invalid_utf8_body_returns_invalid_encoding(self) -> None:
        server = ToolServer(("127.0.0.1", 0), ToolRequestHandler)
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            host, port = server.server_address
            body = b"\xff\xfe\x00"
            req = urllib.request.Request(
                f"http://{host}:{port}/tools/weather",
                data=body,
                method="POST",
                headers={"Content-Type": "application/octet-stream", "Content-Length": str(len(body))},
            )
            try:
                urllib.request.urlopen(req)
            except urllib.error.HTTPError as e:
                self.assertEqual(e.code, 400)
                payload = json.loads(e.read().decode("utf-8"))
            else:
                self.fail("expected HTTP 400")
            self.assertFalse(payload["ok"])
            self.assertEqual(payload["error"]["code"], "invalid_encoding")
        finally:
            server.shutdown()
            server.server_close()

    def test_akshare_route_returns_structured_json(self) -> None:
        server = ToolServer(("127.0.0.1", 0), ToolRequestHandler)
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            host, port = server.server_address
            body = json.dumps(
                {
                    "market": "stock",
                    "action": "quote",
                    "query": "贵州茅台",
                    "startDate": "",
                    "endDate": "",
                    "period": "daily",
                    "adjust": "none",
                    "reportType": "balance_sheet",
                    "limit": 10,
                }
            ).encode("utf-8")
            req = urllib.request.Request(
                f"http://{host}:{port}/tools/akshare",
                data=body,
                method="POST",
                headers={"Content-Type": "application/json", "Content-Length": str(len(body))},
            )
            with patch("python_tools.server.run_akshare_tool") as run_akshare_tool:
                run_akshare_tool.return_value = {
                    "ok": True,
                    "result": {
                        "summary": "ok",
                        "market": "stock",
                        "action": "quote",
                        "resolvedQuery": "600519",
                        "upstream": "ak.stock_zh_a_spot_em",
                        "columns": [],
                        "rows": [],
                        "rowCount": 0,
                        "sampled": False,
                    },
                }
                with urllib.request.urlopen(req) as response:
                    payload = json.loads(response.read().decode("utf-8"))
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["result"]["market"], "stock")
        finally:
            server.shutdown()
            server.server_close()

    def test_fundamental_analyzer_route_returns_structured_json(self) -> None:
        server = ToolServer(("127.0.0.1", 0), ToolRequestHandler)
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            host, port = server.server_address
            body = json.dumps({"query": "贵州茅台"}).encode("utf-8")
            req = urllib.request.Request(
                f"http://{host}:{port}/tools/fundamental-analyzer",
                data=body,
                method="POST",
                headers={"Content-Type": "application/json", "Content-Length": str(len(body))},
            )
            with patch("python_tools.server.run_fundamental_analyzer_tool") as run_fundamental_analyzer_tool:
                run_fundamental_analyzer_tool.return_value = {
                    "ok": True,
                    "result": {
                        "summary": "贵州茅台基本面稳健，但估值偏高。",
                        "market": "cn_stock",
                        "analysisVersion": "v1_cn_stock",
                        "resolvedCompany": {
                            "name": "贵州茅台",
                            "code": "600519",
                            "tsCode": "600519.SH",
                        },
                        "sourceBreakdown": {"companyProfile": "tushare"},
                        "companyProfile": {},
                        "scorecard": {},
                        "financialQuality": {},
                        "profitability": {},
                        "growth": {},
                        "valuation": {},
                        "peerComparison": {},
                        "riskFlags": [],
                        "conclusion": {
                            "oneLineVerdict": "值得长期跟踪，但买点要求更高。",
                            "highlights": [],
                            "coreRisks": [],
                            "watchItems": [],
                        },
                    },
                }
                with urllib.request.urlopen(req) as response:
                    payload = json.loads(response.read().decode("utf-8"))
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["result"]["market"], "cn_stock")
        finally:
            server.shutdown()
            server.server_close()

    def test_news_aggregator_route_returns_structured_json(self) -> None:
        server = ToolServer(("127.0.0.1", 0), ToolRequestHandler)
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            host, port = server.server_address
            body = json.dumps({"query": "贵州茅台", "scope": "stock", "days": 3, "limit": 10}).encode("utf-8")
            req = urllib.request.Request(
                f"http://{host}:{port}/tools/news-aggregator",
                data=body,
                method="POST",
                headers={"Content-Type": "application/json", "Content-Length": str(len(body))},
            )
            with patch("python_tools.server.run_news_aggregator_tool") as run_news_aggregator_tool:
                run_news_aggregator_tool.return_value = {
                    "ok": True,
                    "result": {
                        "summary": "贵州茅台近 3 天新闻情绪偏中性。",
                        "query": "贵州茅台",
                        "scope": "stock",
                        "days": 3,
                        "sentimentOverview": {
                            "positive": 0,
                            "negative": 0,
                            "neutral": 1,
                            "temperature": "中性",
                        },
                        "coreEvents": [
                            {
                                "title": "贵州茅台经营保持稳定",
                                "url": "https://example.com/news",
                                "source": "example.com",
                                "content": "公司经营保持稳定。",
                                "publishedDate": "2026-04-15",
                                "sentiment": "中性",
                                "score": 0.88,
                            }
                        ],
                        "storylines": ["市场关注批价变化"],
                        "watchItems": ["关注后续渠道价格"],
                        "sourcesUsed": ["Tavily"],
                        "notes": ["情绪仅基于标题和摘要关键词。"],
                    },
                }
                with urllib.request.urlopen(req) as response:
                    payload = json.loads(response.read().decode("utf-8"))
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["result"]["query"], "贵州茅台")
        finally:
            server.shutdown()
            server.server_close()

    def test_web_search_route_returns_structured_json(self) -> None:
        server = ToolServer(("127.0.0.1", 0), ToolRequestHandler)
        server_thread = threading.Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            host, port = server.server_address
            body = json.dumps({"query": "Python asyncio", "topic": "general", "limit": 5}).encode("utf-8")
            req = urllib.request.Request(
                f"http://{host}:{port}/tools/web-search",
                data=body,
                method="POST",
                headers={"Content-Type": "application/json", "Content-Length": str(len(body))},
            )
            with patch("python_tools.server.run_web_search_tool") as run_web_search_tool:
                run_web_search_tool.return_value = {
                    "ok": True,
                    "result": {
                        "summary": "检索到 1 条结果。",
                        "query": "Python asyncio",
                        "topic": "general",
                        "results": [
                            {"title": "Docs", "url": "https://docs.python.org/3/library/asyncio.html", "content": "..."}
                        ],
                        "sourcesUsed": ["Tavily"],
                        "notes": ["verify"],
                    },
                }
                with urllib.request.urlopen(req) as response:
                    payload = json.loads(response.read().decode("utf-8"))
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["result"]["topic"], "general")
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
