"""Formatter coverage for AkShare tool payload normalization."""

from __future__ import annotations

import unittest

import pandas as pd

from python_tools.tools.akshare_formatters import format_akshare_result


class TestFormatAkshareResult(unittest.TestCase):
    def test_formats_dataframe_with_summary_sample_and_time_range(self) -> None:
        frame = pd.DataFrame(
            [
                {"代码": "600519", "名称": "贵州茅台", "最新价": 1500.12},
                {"代码": "000001", "名称": "平安银行", "最新价": 12.3},
            ]
        )

        result = format_akshare_result(
            market="stock",
            action="quote",
            resolved_query="贵州茅台",
            upstream="ak.stock_zh_a_spot_em",
            frame=frame,
            limit=1,
            time_range={"startDate": "20260401", "endDate": "20260415", "period": "daily"},
            notes=["snapshot"]
        )

        self.assertTrue(result["ok"])
        payload = result["result"]
        self.assertEqual(payload["market"], "stock")
        self.assertEqual(payload["action"], "quote")
        self.assertEqual(payload["resolvedQuery"], "贵州茅台")
        self.assertEqual(payload["columns"], ["代码", "名称", "最新价"])
        self.assertEqual(payload["rowCount"], 2)
        self.assertTrue(payload["sampled"])
        self.assertEqual(len(payload["rows"]), 1)
        self.assertEqual(payload["timeRange"]["period"], "daily")
        self.assertEqual(payload["notes"], ["snapshot"])
        self.assertIn("贵州茅台", payload["summary"])

    def test_empty_dataframe_returns_structured_error(self) -> None:
        result = format_akshare_result(
            market="stock",
            action="quote",
            resolved_query="贵州茅台",
            upstream="ak.stock_zh_a_spot_em",
            frame=pd.DataFrame(),
            limit=10,
        )

        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "akshare_upstream_empty_result")


if __name__ == "__main__":
    unittest.main()
