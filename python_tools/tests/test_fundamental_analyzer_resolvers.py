"""Resolver coverage for the fundamental analyzer."""

from __future__ import annotations

import unittest

import pandas as pd

from python_tools.tools.fundamental_analyzer_resolvers import (
    FundamentalAnalyzerResolutionError,
    FundamentalAnalyzerResolver,
)


class TestFundamentalAnalyzerResolver(unittest.TestCase):
    def test_resolves_cn_stock_by_name(self) -> None:
        resolver = FundamentalAnalyzerResolver(
            tushare_search=lambda: pd.DataFrame(
                [{"symbol": "600519", "ts_code": "600519.SH", "name": "贵州茅台", "industry": "白酒", "exchange": "SSE"}]
            ),
            akshare_search=lambda: pd.DataFrame(),
        )

        resolved = resolver.resolve("贵州茅台", "cn_stock")

        self.assertEqual(resolved.code, "600519")
        self.assertEqual(resolved.ts_code, "600519.SH")
        self.assertEqual(resolved.industry, "白酒")

    def test_skips_akshare_catalog_when_tushare_catalog_is_available(self) -> None:
        def broken_akshare_search() -> pd.DataFrame:
            raise RuntimeError("akshare should not be called")

        resolver = FundamentalAnalyzerResolver(
            tushare_search=lambda: pd.DataFrame(
                [{"symbol": "600519", "ts_code": "600519.SH", "name": "贵州茅台", "industry": "白酒", "exchange": "SSE"}]
            ),
            akshare_search=broken_akshare_search,
        )

        resolved = resolver.resolve("600519", "cn_stock")

        self.assertEqual(resolved.code, "600519")

    def test_falls_back_to_akshare_when_tushare_catalog_load_fails(self) -> None:
        def broken_tushare_search() -> pd.DataFrame:
            raise RuntimeError("tushare rate limited")

        resolver = FundamentalAnalyzerResolver(
            tushare_search=broken_tushare_search,
            akshare_search=lambda: pd.DataFrame(
                [{"symbol": "600519", "ts_code": "600519.SH", "name": "贵州茅台", "industry": "", "exchange": "SSE"}]
            ),
        )

        resolved = resolver.resolve("600519", "cn_stock")

        self.assertEqual(resolved.code, "600519")

    def test_raises_ambiguous_resolution(self) -> None:
        resolver = FundamentalAnalyzerResolver(
            tushare_search=lambda: pd.DataFrame(
                [
                    {"symbol": "000001", "ts_code": "000001.SZ", "name": "平安银行", "industry": "银行", "exchange": "SZSE"},
                    {"symbol": "000002", "ts_code": "000002.SZ", "name": "平安证券", "industry": "券商", "exchange": "SZSE"},
                ]
            ),
            akshare_search=lambda: pd.DataFrame(),
        )

        with self.assertRaises(FundamentalAnalyzerResolutionError) as ctx:
            resolver.resolve("平安", "cn_stock")

        self.assertEqual(ctx.exception.code, "fundamental_analyzer_company_resolution_ambiguous")

    def test_rejects_unsupported_market(self) -> None:
        resolver = FundamentalAnalyzerResolver(
            tushare_search=lambda: pd.DataFrame(),
            akshare_search=lambda: pd.DataFrame(),
        )

        with self.assertRaises(FundamentalAnalyzerResolutionError) as ctx:
            resolver.resolve("AAPL", "us_stock")

        self.assertEqual(ctx.exception.code, "fundamental_analyzer_market_not_supported")


if __name__ == "__main__":
    unittest.main()
