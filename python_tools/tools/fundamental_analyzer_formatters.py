"""Format structured payloads for the fundamental analyzer tool."""

from __future__ import annotations

from typing import Any

from python_tools.models import FundamentalAnalyzerToolResponsePayload, err_response
from python_tools.tools.fundamental_analyzer_resolvers import ResolvedCompany


def format_fundamental_analyzer_result(
    company: ResolvedCompany,
    bundle: dict[str, Any],
    metrics: dict[str, Any],
    scorecard: dict[str, dict[str, Any]],
    risk_flags: list[dict[str, str]],
) -> FundamentalAnalyzerToolResponsePayload:
    if not scorecard:
        return err_response(
            "fundamental_analyzer_insufficient_data",
            "Insufficient data to build a structured fundamental analysis.",
        )

    company_profile = bundle.get("company_profile", {}) or {
        "businessSummary": f"{company.name} 的公司画像数据不足，当前结论主要基于可获取财务指标。",
        "industryPosition": company.industry or "行业信息不足",
        "businessModel": "业务模式待补充",
        "competitiveMoats": [],
    }

    highlights = []
    if scorecard.get("financialQuality", {}).get("score", 0) >= 4:
        highlights.append("财务质量整体较强")
    if scorecard.get("profitability", {}).get("score", 0) >= 4:
        highlights.append("盈利能力处于较高水平")

    watch_items = []
    if scorecard.get("valuation", {}).get("score", 0) <= 2:
        watch_items.append("关注估值消化和买入安全边际")
    if bundle.get("notes"):
        watch_items.append("持续跟踪数据口径和后续财报更新")

    conclusion = {
        "oneLineVerdict": _build_one_line_verdict(company.name, scorecard),
        "highlights": highlights,
        "coreRisks": [flag["title"] for flag in risk_flags[:3]],
        "watchItems": watch_items,
    }

    summary = f"{company.name}{'基本面扎实' if scorecard['overall']['score'] >= 4 else '需要更谨慎评估'}，{scorecard['valuation']['reason']}"

    result = {
        "summary": summary,
        "market": company.market,
        "analysisVersion": "v1_cn_stock",
        "resolvedCompany": {
            "name": company.name,
            "code": company.code,
            **({"tsCode": company.ts_code} if company.ts_code else {}),
            **({"exchange": company.exchange} if company.exchange else {}),
            **({"industry": company.industry} if company.industry else {}),
        },
        "sourceBreakdown": bundle.get("providers", {}),
        "companyProfile": company_profile,
        "scorecard": scorecard,
        "financialQuality": metrics.get("financial_quality", {}),
        "profitability": metrics.get("profitability", {}),
        "growth": metrics.get("growth", {}),
        "valuation": metrics.get("valuation", {}),
        "peerComparison": metrics.get("peer_comparison", {}),
        "riskFlags": risk_flags,
        "conclusion": conclusion,
    }

    notes = list(bundle.get("notes", []))
    valuation_assumptions = metrics.get("valuation", {}).get("assumptions", [])
    if valuation_assumptions:
        notes.extend([str(note) for note in valuation_assumptions])
    if notes:
        result["notes"] = notes

    return {"ok": True, "result": result}


def _build_one_line_verdict(company_name: str, scorecard: dict[str, dict[str, Any]]) -> str:
    overall_score = scorecard["overall"]["score"]
    valuation_score = scorecard["valuation"]["score"]
    if overall_score >= 4 and valuation_score >= 3:
        return f"{company_name} 基本面较强，值得持续跟踪。"
    if overall_score >= 4 and valuation_score <= 2:
        return f"{company_name} 基本面较强，但当前估值要求更高。"
    if overall_score == 3:
        return f"{company_name} 基本面与估值信号分化，建议谨慎评估。"
    return f"{company_name} 当前综合基本面吸引力一般，建议保持谨慎。"
