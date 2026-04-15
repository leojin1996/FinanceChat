"""Resolver coverage for AkShare market query normalization."""

from __future__ import annotations

import unittest

import pandas as pd

from python_tools.tools.akshare_resolvers import AkshareResolutionError, AkshareResolver


class TestAkshareResolver(unittest.TestCase):
    def setUp(self) -> None:
        self.resolver = AkshareResolver(
            catalog_loaders={
                "stock": lambda: pd.DataFrame(
                    [{"代码": "600519", "名称": "贵州茅台"}, {"代码": "000001", "名称": "平安银行"}]
                ),
                "industry_board": lambda: pd.DataFrame([{"板块名称": "小金属"}, {"板块名称": "银行"}]),
                "concept_board": lambda: pd.DataFrame([{"板块名称": "绿色电力"}, {"板块名称": "算力"}]),
                "etf": lambda: pd.DataFrame([{"代码": "159915", "名称": "创业板ETF"}]),
                "convertible_bond": lambda: pd.DataFrame([{"symbol": "123001", "name": "蓝标转债"}]),
                "futures": lambda: pd.DataFrame(
                    [{"symbol": "V0", "name": "PVC主连"}, {"symbol": "RB0", "name": "螺纹钢主连"}]
                ),
                "option": lambda: pd.DataFrame([{"代码": "10002530", "名称": "沪深300购4月3500"}]),
            }
        )

    def test_resolves_stock_by_name(self) -> None:
        resolved = self.resolver.resolve("stock", "贵州茅台")
        self.assertEqual(resolved.code, "600519")
        self.assertEqual(resolved.display_name, "贵州茅台")

    def test_resolves_board_by_name(self) -> None:
        resolved = self.resolver.resolve("industry_board", "小金属")
        self.assertEqual(resolved.akshare_symbol, "小金属")

    def test_resolves_etf_bond_futures_option_and_forex(self) -> None:
        self.assertEqual(self.resolver.resolve("etf", "创业板ETF").code, "159915")
        self.assertEqual(self.resolver.resolve("convertible_bond", "蓝标转债").code, "123001")
        self.assertEqual(self.resolver.resolve("futures", "PVC主连").akshare_symbol, "PVC主连")
        self.assertEqual(self.resolver.resolve("option", "10002530").code, "10002530")
        self.assertEqual(self.resolver.resolve("forex", "USD").akshare_symbol, "美元")

    def test_raises_ambiguous_resolution(self) -> None:
        resolver = AkshareResolver(
            catalog_loaders={
                "stock": lambda: pd.DataFrame(
                    [{"代码": "000001", "名称": "平安银行"}, {"代码": "000002", "名称": "平安证券"}]
                )
            }
        )

        with self.assertRaises(AkshareResolutionError) as ctx:
            resolver.resolve("stock", "平安")

        self.assertEqual(ctx.exception.code, "akshare_symbol_resolution_ambiguous")


if __name__ == "__main__":
    unittest.main()
