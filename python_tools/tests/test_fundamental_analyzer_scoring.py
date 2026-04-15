"""Scorecard and risk flag logic for the fundamental analyzer."""

from __future__ import annotations

import unittest

from python_tools.tools.fundamental_analyzer_scoring import build_scorecard


class TestFundamentalAnalyzerScoring(unittest.TestCase):
    def test_penalizes_expensive_valuation_and_flags_weak_cash_conversion(self) -> None:
        scorecard, risk_flags = build_scorecard(
            {
                "financial_quality": {
                    "cash_conversion_ratio": 0.6,
                    "debt_to_asset": 0.35,
                    "receivables_vs_revenue_gap": 0.02,
                    "inventory_vs_revenue_gap": 0.01,
                    "goodwill_to_equity": 0.05,
                },
                "profitability": {"roe": 28.0, "gross_margin": 91.0, "net_margin": 52.0},
                "growth": {"revenue_growth_trend": "moderate", "net_income_growth_trend": "moderate"},
                "valuation": {"relative_valuation": "expensive", "margin_of_safety": -0.20},
            }
        )

        self.assertEqual(scorecard["valuation"]["score"], 2)
        self.assertEqual(scorecard["overall"]["score"], 3)
        self.assertTrue(any(flag["title"] == "经营现金流弱于净利润" for flag in risk_flags))


if __name__ == "__main__":
    unittest.main()
