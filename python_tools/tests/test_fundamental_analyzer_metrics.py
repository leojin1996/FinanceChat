"""Metric calculations for the fundamental analyzer."""

from __future__ import annotations

import unittest

import pandas as pd

from python_tools.tools.fundamental_analyzer_metrics import build_analysis_metrics


class TestFundamentalAnalyzerMetrics(unittest.TestCase):
    def test_builds_quality_growth_and_valuation_metrics(self) -> None:
        bundle = {
            "company_profile": {"businessSummary": "高端白酒龙头"},
            "income": pd.DataFrame(
                [
                    {"end_date": "20241231", "revenue": 100.0, "n_income": 50.0},
                    {"end_date": "20231231", "revenue": 90.0, "n_income": 42.0},
                    {"end_date": "20221231", "revenue": 80.0, "n_income": 36.0},
                ]
            ),
            "cashflow": pd.DataFrame(
                [
                    {"end_date": "20241231", "n_cashflow_act": 55.0, "capex": 5.0},
                ]
            ),
            "balancesheet": pd.DataFrame(
                [
                    {"end_date": "20241231", "total_assets": 300.0, "total_liab": 90.0, "goodwill": 10.0},
                ]
            ),
            "fina_indicator": pd.DataFrame(
                [
                    {"end_date": "20241231", "roe": 28.5, "grossprofit_margin": 91.0, "netprofit_margin": 52.0},
                ]
            ),
            "daily_basic": pd.DataFrame(
                [
                    {"trade_date": "20250415", "pe_ttm": 25.0, "pb": 8.0, "ps_ttm": 12.0},
                ]
            ),
            "peers": pd.DataFrame(
                [
                    {"name": "五粮液", "pe_ttm": 20.0, "pb": 6.5, "roe": 22.0, "gross_margin": 75.0},
                    {"name": "泸州老窖", "pe_ttm": 22.0, "pb": 7.0, "roe": 25.0, "gross_margin": 78.0},
                ]
            ),
            "providers": {"financials": "tushare", "valuation": "tushare"},
            "notes": [],
        }

        metrics = build_analysis_metrics(bundle)

        self.assertGreater(metrics["financial_quality"]["cash_conversion_ratio"], 1.0)
        self.assertAlmostEqual(metrics["financial_quality"]["debt_to_asset"], 0.30, places=2)
        self.assertEqual(metrics["growth"]["revenue_growth_trend"], "moderate")
        self.assertEqual(metrics["valuation"]["current_pe"], 25.0)
        self.assertTrue(metrics["valuation"]["dcf"]["available"])


if __name__ == "__main__":
    unittest.main()
