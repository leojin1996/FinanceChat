"""Validation helpers for weather, AkShare, and fundamental analyzer tool requests."""

import unittest

from python_tools.models import (
    AkshareToolRequest,
    FundamentalAnalyzerToolRequest,
    NewsAggregatorToolRequest,
    WeatherToolRequest,
    WebSearchToolRequest,
    clamp_days,
    clamp_limit,
    err_response,
)


class TestWeatherToolRequest(unittest.TestCase):
    def test_valid_minimal(self) -> None:
        req = WeatherToolRequest.from_json(
            {
                "locationQuery": "Shanghai",
                "useIpLocation": False,
                "days": 3,
                "includeLifestyleAdvice": True,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.locationQuery, "Shanghai")
        self.assertFalse(req.useIpLocation)
        self.assertEqual(req.days, 3)

    def test_strips_location_query(self) -> None:
        req = WeatherToolRequest.from_json(
            {
                "locationQuery": "  Paris  ",
                "useIpLocation": False,
                "days": 1,
                "includeLifestyleAdvice": False,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.locationQuery, "Paris")

    def test_rejects_bad_types(self) -> None:
        self.assertIsNone(WeatherToolRequest.from_json([]))
        self.assertIsNone(WeatherToolRequest.from_json({"locationQuery": 1}))
        self.assertIsNone(WeatherToolRequest.from_json({"locationQuery": "x", "useIpLocation": "no"}))
        self.assertIsNone(WeatherToolRequest.from_json({"locationQuery": "x", "useIpLocation": False, "days": 1.5}))

    def test_integer_float_days(self) -> None:
        req = WeatherToolRequest.from_json(
            {
                "locationQuery": "Berlin",
                "useIpLocation": False,
                "days": 2.0,
                "includeLifestyleAdvice": True,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.days, 2)


class TestClampDays(unittest.TestCase):
    def test_clamp(self) -> None:
        self.assertEqual(clamp_days(0), 1)
        self.assertEqual(clamp_days(100), 5)
        self.assertEqual(clamp_days(3), 3)


class TestAkshareToolRequest(unittest.TestCase):
    def test_valid_request(self) -> None:
        req = AkshareToolRequest.from_json(
            {
                "market": "stock",
                "action": "history",
                "query": " 贵州茅台 ",
                "startDate": "2026-04-01",
                "endDate": "2026/04/15",
                "period": "daily",
                "adjust": "hfq",
                "reportType": "income_statement",
                "limit": 12,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.market, "stock")
        self.assertEqual(req.action, "history")
        self.assertEqual(req.query, "贵州茅台")
        self.assertEqual(req.startDate, "20260401")
        self.assertEqual(req.endDate, "20260415")
        self.assertEqual(req.limit, 12)

    def test_defaults_and_clamps(self) -> None:
        req = AkshareToolRequest.from_json({"market": "stock", "action": "quote", "limit": 999})
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.query, "")
        self.assertEqual(req.period, "daily")
        self.assertEqual(req.adjust, "none")
        self.assertEqual(req.reportType, "balance_sheet")
        self.assertEqual(req.limit, 50)

    def test_rejects_bad_types(self) -> None:
        self.assertIsNone(AkshareToolRequest.from_json([]))
        self.assertIsNone(AkshareToolRequest.from_json({"market": 1, "action": "quote"}))
        self.assertIsNone(AkshareToolRequest.from_json({"market": "stock", "action": False}))
        self.assertIsNone(AkshareToolRequest.from_json({"market": "stock", "action": "quote", "limit": "10"}))


class TestClampLimit(unittest.TestCase):
    def test_clamp(self) -> None:
        self.assertEqual(clamp_limit(0), 1)
        self.assertEqual(clamp_limit(100), 50)
        self.assertEqual(clamp_limit(12), 12)


class TestFundamentalAnalyzerToolRequest(unittest.TestCase):
    def test_defaults_and_trim(self) -> None:
        req = FundamentalAnalyzerToolRequest.from_json({"query": " 贵州茅台 "})
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.query, "贵州茅台")
        self.assertEqual(req.market, "cn_stock")

    def test_rejects_bad_types(self) -> None:
        self.assertIsNone(FundamentalAnalyzerToolRequest.from_json([]))
        self.assertIsNone(FundamentalAnalyzerToolRequest.from_json({"query": 1}))
        self.assertIsNone(FundamentalAnalyzerToolRequest.from_json({"query": "贵州茅台", "market": 1}))


class TestNewsAggregatorToolRequest(unittest.TestCase):
    def test_defaults_trim_and_clamp(self) -> None:
        req = NewsAggregatorToolRequest.from_json(
            {
                "query": " 贵州茅台 ",
                "scope": "stock",
                "days": 60,
                "limit": 100,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.query, "贵州茅台")
        self.assertEqual(req.scope, "stock")
        self.assertEqual(req.days, 30)
        self.assertEqual(req.limit, 20)

    def test_rejects_bad_types_and_empty_query(self) -> None:
        self.assertIsNone(NewsAggregatorToolRequest.from_json([]))
        self.assertIsNone(NewsAggregatorToolRequest.from_json({"query": ""}))
        self.assertIsNone(NewsAggregatorToolRequest.from_json({"query": "贵州茅台", "scope": 1}))
        self.assertIsNone(NewsAggregatorToolRequest.from_json({"query": "贵州茅台", "days": 1.5}))
        self.assertIsNone(NewsAggregatorToolRequest.from_json({"query": "贵州茅台", "limit": "10"}))


class TestWebSearchToolRequest(unittest.TestCase):
    def test_defaults_trim_and_clamp(self) -> None:
        req = WebSearchToolRequest.from_json(
            {
                "query": "  hello ",
                "topic": "finance",
                "limit": 99,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.query, "hello")
        self.assertEqual(req.topic, "finance")
        self.assertEqual(req.limit, 20)

    def test_unknown_topic_falls_back_to_general(self) -> None:
        req = WebSearchToolRequest.from_json({"query": "x", "topic": "news", "limit": 3})
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.topic, "general")

    def test_rejects_bad_types_and_empty_query(self) -> None:
        self.assertIsNone(WebSearchToolRequest.from_json([]))
        self.assertIsNone(WebSearchToolRequest.from_json({"query": ""}))
        self.assertIsNone(WebSearchToolRequest.from_json({"query": "x", "topic": 1}))
        self.assertIsNone(WebSearchToolRequest.from_json({"query": "x", "limit": "10"}))


class TestErrResponse(unittest.TestCase):
    def test_shape(self) -> None:
        e = err_response("x", "y")
        self.assertFalse(e["ok"])
        self.assertEqual(e["error"]["code"], "x")
        self.assertEqual(e["error"]["message"], "y")


if __name__ == "__main__":
    unittest.main()
