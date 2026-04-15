"""Router coverage for the fundamental analyzer."""

from __future__ import annotations

from dataclasses import dataclass
import unittest

import pandas as pd

from python_tools.models import FundamentalAnalyzerToolRequest
from python_tools.tools.fundamental_analyzer_resolvers import ResolvedCompany
from python_tools.tools.fundamental_analyzer_router import run_fundamental_analyzer_tool


@dataclass
class FakeResolver:
    should_raise: Exception | None = None

    def resolve(self, query: str, market: str) -> ResolvedCompany:
        if self.should_raise is not None:
            raise self.should_raise
        return ResolvedCompany(
            market=market,
            query=query,
            code="600519",
            ts_code="600519.SH",
            name="贵州茅台",
            exchange="SSE",
            industry="白酒",
        )


@dataclass
class FakeDataClient:
    bundle: dict

    def fetch_company_bundle(self, company: ResolvedCompany) -> dict:
        return self.bundle


class TestFundamentalAnalyzerRouter(unittest.TestCase):
    def test_returns_structured_success(self) -> None:
        bundle = {
            "company_profile": {"businessSummary": "高端白酒龙头"},
            "income": pd.DataFrame(
                [
                    {"end_date": "20241231", "revenue": 100.0, "n_income": 50.0},
                    {"end_date": "20231231", "revenue": 90.0, "n_income": 42.0},
                ]
            ),
            "cashflow": pd.DataFrame([{"end_date": "20241231", "n_cashflow_act": 55.0, "capex": 5.0}]),
            "balancesheet": pd.DataFrame([{"end_date": "20241231", "total_assets": 300.0, "total_liab": 90.0}]),
            "fina_indicator": pd.DataFrame([{"end_date": "20241231", "roe": 28.5, "grossprofit_margin": 91.0, "netprofit_margin": 52.0}]),
            "daily_basic": pd.DataFrame([{"trade_date": "20250415", "pe_ttm": 25.0, "pb": 8.0, "ps_ttm": 12.0}]),
            "peers": pd.DataFrame([{"name": "五粮液", "pe_ttm": 20.0, "pb": 6.5, "roe": 22.0, "gross_margin": 75.0}]),
            "providers": {"financials": "tushare", "valuation": "tushare"},
            "notes": ["Tushare 缺少部分估值历史，已用 AkShare 补齐。"],
        }

        result = run_fundamental_analyzer_tool(
            FundamentalAnalyzerToolRequest(query="贵州茅台"),
            resolver=FakeResolver(),
            data_client=FakeDataClient(bundle=bundle),
        )

        self.assertTrue(result["ok"])
        self.assertEqual(result["result"]["resolvedCompany"]["code"], "600519")
        self.assertIn("notes", result["result"])

    def test_returns_insufficient_data_when_core_tables_are_missing(self) -> None:
        result = run_fundamental_analyzer_tool(
            FundamentalAnalyzerToolRequest(query="贵州茅台"),
            resolver=FakeResolver(),
            data_client=FakeDataClient(bundle={"providers": {}, "notes": []}),
        )

        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "fundamental_analyzer_insufficient_data")


if __name__ == "__main__":
    unittest.main()
