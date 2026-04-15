"""Formatter coverage for the fundamental analyzer."""

from __future__ import annotations

import unittest

from python_tools.tools.fundamental_analyzer_formatters import format_fundamental_analyzer_result
from python_tools.tools.fundamental_analyzer_resolvers import ResolvedCompany


class TestFundamentalAnalyzerFormatters(unittest.TestCase):
    def test_formats_structured_success_payload(self) -> None:
        company = ResolvedCompany(
            market="cn_stock",
            query="贵州茅台",
            code="600519",
            ts_code="600519.SH",
            name="贵州茅台",
            exchange="SSE",
            industry="白酒",
        )
        bundle = {
            "providers": {"financials": "tushare", "valuation": "akshare"},
            "notes": ["Tushare 缺少部分估值历史，已用 AkShare 补齐。"],
            "company_profile": {
                "businessSummary": "高端白酒龙头",
                "industryPosition": "行业龙头",
                "businessModel": "高毛利品牌消费品",
                "competitiveMoats": ["品牌", "渠道"],
            },
        }
        metrics = {
            "financial_quality": {"cash_conversion_ratio": 1.1, "debt_to_asset": 0.30},
            "profitability": {"roe": 28.5, "gross_margin": 91.0, "net_margin": 52.0},
            "growth": {"revenue_growth_trend": "moderate", "net_income_growth_trend": "moderate"},
            "valuation": {
                "current_pe": 25.0,
                "relative_valuation": "expensive",
                "margin_of_safety": -0.10,
                "dcf": {"available": True, "value_low": 1400.0, "value_high": 1550.0},
                "assumptions": ["折现率 10%", "永续增长率 3%"],
            },
            "peer_comparison": {"selectedPeers": ["五粮液", "泸州老窖"], "relativePosition": "估值偏高"},
        }
        scorecard = {
            "financialQuality": {"score": 5, "reason": "现金流表现强"},
            "profitability": {"score": 5, "reason": "盈利能力领先"},
            "growth": {"score": 4, "reason": "增长稳健"},
            "valuation": {"score": 2, "reason": "估值偏高"},
            "risk": {"score": 4, "reason": "财务红旗较少"},
            "overall": {"score": 4, "reason": "基本面扎实，但估值要求更高"},
        }
        risk_flags = [{"severity": "medium", "title": "估值偏高", "detail": "当前估值高于同行中位数。"}]

        result = format_fundamental_analyzer_result(company, bundle, metrics, scorecard, risk_flags)

        self.assertTrue(result["ok"])
        self.assertEqual(result["result"]["market"], "cn_stock")
        self.assertEqual(result["result"]["resolvedCompany"]["code"], "600519")
        self.assertEqual(result["result"]["sourceBreakdown"]["financials"], "tushare")
        self.assertEqual(result["result"]["scorecard"]["valuation"]["score"], 2)
        self.assertEqual(result["result"]["riskFlags"][0]["title"], "估值偏高")


if __name__ == "__main__":
    unittest.main()
