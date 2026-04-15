"""Router and orchestration for the fundamental analyzer tool."""

from __future__ import annotations

from typing import Any

import pandas as pd

from python_tools.models import (
    FundamentalAnalyzerToolRequest,
    FundamentalAnalyzerToolResponsePayload,
    err_response,
)
from python_tools.tools.fundamental_analyzer_data import FundamentalAnalyzerDataClient
from python_tools.tools.fundamental_analyzer_formatters import format_fundamental_analyzer_result
from python_tools.tools.fundamental_analyzer_metrics import build_analysis_metrics
from python_tools.tools.fundamental_analyzer_resolvers import (
    FundamentalAnalyzerResolutionError,
    FundamentalAnalyzerResolver,
)
from python_tools.tools.fundamental_analyzer_scoring import build_scorecard


def run_fundamental_analyzer_tool(
    req: FundamentalAnalyzerToolRequest,
    resolver: FundamentalAnalyzerResolver | None = None,
    data_client: FundamentalAnalyzerDataClient | None = None,
) -> FundamentalAnalyzerToolResponsePayload:
    if not req.query.strip():
        return err_response(
            "fundamental_analyzer_invalid_arguments",
            "Query is required for fundamental analysis.",
        )

    resolver = resolver or FundamentalAnalyzerResolver()
    data_client = data_client or FundamentalAnalyzerDataClient()

    try:
        company = resolver.resolve(req.query, req.market)
        bundle = data_client.fetch_company_bundle(company)
    except FundamentalAnalyzerResolutionError as error:
        return err_response(error.code, error.message, error.details)
    except Exception as error:
        return err_response(
            "fundamental_analyzer_upstream_transport_error",
            str(error),
        )

    if not _has_core_analysis_data(bundle):
        return err_response(
            "fundamental_analyzer_insufficient_data",
            "Core financial data is insufficient for a credible fundamental analysis.",
        )

    metrics = build_analysis_metrics(bundle)
    scorecard, risk_flags = build_scorecard(metrics)
    return format_fundamental_analyzer_result(company, bundle, metrics, scorecard, risk_flags)


def _has_core_analysis_data(bundle: dict[str, Any]) -> bool:
    frames = [bundle.get("income"), bundle.get("cashflow"), bundle.get("balancesheet"), bundle.get("fina_indicator"), bundle.get("daily_basic")]
    available = 0
    for frame in frames:
        if isinstance(frame, pd.DataFrame) and not frame.empty:
            available += 1
    return available >= 3
