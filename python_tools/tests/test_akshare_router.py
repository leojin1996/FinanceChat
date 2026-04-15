"""Dispatch coverage for the AkShare router."""

from __future__ import annotations

from dataclasses import dataclass
from types import SimpleNamespace
import unittest

import pandas as pd

from python_tools.models import AkshareToolRequest
from python_tools.tools.akshare_router import run_akshare_tool


@dataclass
class FakeResolvedQuery:
    market: str
    query: str
    code: str
    display_name: str
    akshare_symbol: str
    metadata: dict[str, str]


class FakeResolver:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def resolve(self, market: str, query: str) -> FakeResolvedQuery:
        self.calls.append((market, query))
        mapping = {
            "stock": FakeResolvedQuery("stock", query, "600519", "贵州茅台", "600519", {"exchange": "sh"}),
            "industry_board": FakeResolvedQuery("industry_board", query, query, query, query, {}),
            "concept_board": FakeResolvedQuery("concept_board", query, query, query, query, {}),
            "etf": FakeResolvedQuery("etf", query, "159915", "创业板ETF", "159915", {}),
            "convertible_bond": FakeResolvedQuery("convertible_bond", query, "123001", "蓝标转债", "123001", {}),
            "futures": FakeResolvedQuery("futures", query, "V0", "PVC主连", "PVC主连", {}),
            "option": FakeResolvedQuery("option", query, "10002530", "沪深300购4月3500", "10002530", {}),
            "forex": FakeResolvedQuery("forex", query, "USD", "美元", "美元", {}),
        }
        return mapping[market]


class TestAkshareRouter(unittest.TestCase):
    def test_stock_quote_uses_single_stock_detail_when_full_market_quote_is_unavailable(self) -> None:
        def broken_full_market_quote() -> pd.DataFrame:
            raise RuntimeError("stock_zh_a_spot_em unavailable")

        def single_stock_detail(symbol: str) -> pd.DataFrame:
            self.assertEqual(symbol, "600519")
            return pd.DataFrame(
                [
                    {"item": "股票代码", "value": "600519"},
                    {"item": "股票简称", "value": "贵州茅台"},
                    {"item": "最新", "value": 1528.0},
                    {"item": "总市值", "value": 1919870000000},
                ]
            )

        ak = SimpleNamespace(
            stock_zh_a_spot_em=broken_full_market_quote,
            stock_individual_info_em=single_stock_detail,
        )

        result = run_akshare_tool(
            AkshareToolRequest(market="stock", action="quote", query="贵州茅台"),
            ak_module=ak,
            resolver=FakeResolver(),
        )

        self.assertTrue(result["ok"])
        self.assertEqual(result["result"]["upstream"], "ak.stock_individual_info_em")
        self.assertEqual(result["result"]["rows"][0]["代码"], "600519")
        self.assertEqual(result["result"]["rows"][0]["名称"], "贵州茅台")
        self.assertEqual(result["result"]["rows"][0]["最新价"], 1528.0)

    def test_stock_quote_falls_back_to_sina_spot_when_single_stock_detail_is_unavailable(self) -> None:
        def broken_single_stock_detail(symbol: str) -> pd.DataFrame:
            self.assertEqual(symbol, "600519")
            raise RuntimeError("stock_individual_info_em unavailable")

        def sina_spot_quote() -> pd.DataFrame:
            return pd.DataFrame(
                [
                    {"代码": "sz000001", "名称": "平安银行", "最新价": 11.2},
                    {"代码": "sh600519", "名称": "贵州茅台", "最新价": 1467.5},
                ]
            )

        ak = SimpleNamespace(
            stock_individual_info_em=broken_single_stock_detail,
            stock_zh_a_spot=sina_spot_quote,
        )

        result = run_akshare_tool(
            AkshareToolRequest(market="stock", action="quote", query="贵州茅台"),
            ak_module=ak,
            resolver=FakeResolver(),
        )

        self.assertTrue(result["ok"])
        self.assertEqual(result["result"]["upstream"], "ak.stock_zh_a_spot")
        self.assertEqual(result["result"]["rowCount"], 1)
        self.assertEqual(result["result"]["rows"][0]["代码"], "sh600519")
        self.assertEqual(result["result"]["rows"][0]["最新价"], 1467.5)

    def test_dispatches_market_actions_to_expected_akshare_functions(self) -> None:
        calls: list[tuple[str, tuple, dict]] = []

        def frame(name: str):
            def _fn(*args, **kwargs):
                calls.append((name, args, kwargs))
                return pd.DataFrame([{"来源": name, "值": 1}])

            return _fn

        ak = SimpleNamespace(
            stock_zh_a_spot_em=frame("stock_zh_a_spot_em"),
            stock_individual_info_em=frame("stock_individual_info_em"),
            stock_zh_a_hist=frame("stock_zh_a_hist"),
            stock_zh_a_minute=frame("stock_zh_a_minute"),
            stock_bid_ask_em=frame("stock_bid_ask_em"),
            stock_individual_fund_flow=frame("stock_individual_fund_flow"),
            stock_market_fund_flow=frame("stock_market_fund_flow"),
            stock_financial_report_sina=frame("stock_financial_report_sina"),
            stock_financial_analysis_indicator=frame("stock_financial_analysis_indicator"),
            stock_yjbb_em=frame("stock_yjbb_em"),
            stock_yjyg_em=frame("stock_yjyg_em"),
            stock_board_industry_name_em=frame("stock_board_industry_name_em"),
            stock_board_industry_hist_em=frame("stock_board_industry_hist_em"),
            stock_board_concept_name_em=frame("stock_board_concept_name_em"),
            stock_board_concept_hist_em=frame("stock_board_concept_hist_em"),
            fund_etf_spot_em=frame("fund_etf_spot_em"),
            fund_etf_hist_em=frame("fund_etf_hist_em"),
            bond_zh_hs_cov_spot=frame("bond_zh_hs_cov_spot"),
            futures_display_main_sina=frame("futures_display_main_sina"),
            futures_hist_em=frame("futures_hist_em"),
            option_current_em=frame("option_current_em"),
            option_finance_minute_sina=frame("option_finance_minute_sina"),
            currency_boc_sina=frame("currency_boc_sina"),
        )
        resolver = FakeResolver()

        requests = [
            AkshareToolRequest(market="stock", action="quote", query="贵州茅台"),
            AkshareToolRequest(market="stock", action="history", query="贵州茅台", startDate="20260401", endDate="20260415"),
            AkshareToolRequest(market="stock", action="intraday", query="贵州茅台", period="15m"),
            AkshareToolRequest(market="stock", action="order_book", query="贵州茅台"),
            AkshareToolRequest(market="stock", action="fund_flow", query="贵州茅台"),
            AkshareToolRequest(market="stock", action="market_fund_flow"),
            AkshareToolRequest(market="stock", action="financial_report", query="贵州茅台", reportType="income_statement"),
            AkshareToolRequest(market="stock", action="financial_indicator", query="贵州茅台"),
            AkshareToolRequest(market="stock", action="earnings_report", endDate="20260331"),
            AkshareToolRequest(market="stock", action="earnings_forecast", endDate="20260331"),
            AkshareToolRequest(market="industry_board", action="list"),
            AkshareToolRequest(market="industry_board", action="history", query="小金属"),
            AkshareToolRequest(market="concept_board", action="list"),
            AkshareToolRequest(market="concept_board", action="history", query="绿色电力"),
            AkshareToolRequest(market="etf", action="quote", query="创业板ETF"),
            AkshareToolRequest(market="etf", action="history", query="创业板ETF"),
            AkshareToolRequest(market="convertible_bond", action="quote", query="蓝标转债"),
            AkshareToolRequest(market="futures", action="main_contracts"),
            AkshareToolRequest(market="futures", action="history", query="PVC主连"),
            AkshareToolRequest(market="option", action="quote", query="10002530"),
            AkshareToolRequest(market="option", action="history", query="10002530"),
            AkshareToolRequest(market="forex", action="quote", query="USD"),
            AkshareToolRequest(market="forex", action="history", query="USD", startDate="20260401", endDate="20260415"),
        ]

        for req in requests:
            result = run_akshare_tool(req, ak_module=ak, resolver=resolver)
            self.assertTrue(result["ok"], msg=f"{req.market}:{req.action}")

        self.assertEqual(
            [name for name, _, _ in calls],
            [
                "stock_individual_info_em",
                "stock_zh_a_hist",
                "stock_zh_a_minute",
                "stock_bid_ask_em",
                "stock_individual_fund_flow",
                "stock_market_fund_flow",
                "stock_financial_report_sina",
                "stock_financial_analysis_indicator",
                "stock_yjbb_em",
                "stock_yjyg_em",
                "stock_board_industry_name_em",
                "stock_board_industry_hist_em",
                "stock_board_concept_name_em",
                "stock_board_concept_hist_em",
                "fund_etf_spot_em",
                "fund_etf_hist_em",
                "bond_zh_hs_cov_spot",
                "futures_display_main_sina",
                "futures_hist_em",
                "option_current_em",
                "option_finance_minute_sina",
                "currency_boc_sina",
                "currency_boc_sina",
            ],
        )


if __name__ == "__main__":
    unittest.main()
