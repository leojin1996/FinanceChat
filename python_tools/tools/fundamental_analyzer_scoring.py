"""Scorecard and risk-flag rules for the fundamental analyzer."""

from __future__ import annotations

from typing import Any


def build_scorecard(analysis_inputs: dict[str, Any]) -> tuple[dict[str, dict[str, Any]], list[dict[str, str]]]:
    financial_quality = analysis_inputs.get("financial_quality", {})
    profitability = analysis_inputs.get("profitability", {})
    growth = analysis_inputs.get("growth", {})
    valuation = analysis_inputs.get("valuation", {})

    risk_flags = _build_risk_flags(financial_quality, profitability, growth, valuation)

    financial_score = _score_financial_quality(financial_quality)
    profitability_score = _score_profitability(profitability)
    growth_score = _score_growth(growth)
    valuation_score = _score_valuation(valuation)
    risk_score = _score_risk(risk_flags)

    overall_weighted = (
        0.30 * financial_score
        + 0.25 * profitability_score
        + 0.15 * growth_score
        + 0.10 * valuation_score
        + 0.20 * risk_score
    )
    overall_score = _clamp_score(round(overall_weighted))

    scorecard = {
        "financialQuality": {"score": financial_score, "reason": _financial_reason(financial_quality)},
        "profitability": {"score": profitability_score, "reason": _profitability_reason(profitability)},
        "growth": {"score": growth_score, "reason": _growth_reason(growth)},
        "valuation": {"score": valuation_score, "reason": _valuation_reason(valuation)},
        "risk": {"score": risk_score, "reason": _risk_reason(risk_flags)},
        "overall": {
            "score": overall_score,
            "reason": "基本面较强，但需要同时结合估值与风险信号判断。"
            if overall_score >= 4
            else "基本面与估值信号存在分化，需要更谨慎评估。"
            if overall_score == 3
            else "当前综合基本面与风险信号偏弱，需要保持谨慎。",
        },
    }
    return scorecard, risk_flags


def _build_risk_flags(
    financial_quality: dict[str, Any],
    profitability: dict[str, Any],
    growth: dict[str, Any],
    valuation: dict[str, Any],
) -> list[dict[str, str]]:
    flags: list[dict[str, str]] = []

    cash_conversion = financial_quality.get("cash_conversion_ratio")
    if cash_conversion is not None and cash_conversion < 0.8:
        flags.append(
            {
                "severity": "high",
                "title": "经营现金流弱于净利润",
                "detail": "经营现金流与净利润匹配度偏弱，利润质量需要警惕。",
            }
        )

    debt_to_asset = financial_quality.get("debt_to_asset")
    if debt_to_asset is not None and debt_to_asset > 0.6:
        flags.append(
            {
                "severity": "medium",
                "title": "资产负债率偏高",
                "detail": "当前资产负债率高于常见非金融行业安全区间。",
            }
        )

    receivables_gap = financial_quality.get("receivables_vs_revenue_gap")
    if receivables_gap is not None and receivables_gap > 0.15:
        flags.append(
            {
                "severity": "medium",
                "title": "应收账款增速高于营收",
                "detail": "应收账款扩张快于营收，需关注收入确认质量。",
            }
        )

    inventory_gap = financial_quality.get("inventory_vs_revenue_gap")
    if inventory_gap is not None and inventory_gap > 0.15:
        flags.append(
            {
                "severity": "medium",
                "title": "存货增速高于营收",
                "detail": "存货扩张快于营收，需关注库存和需求匹配度。",
            }
        )

    goodwill_ratio = financial_quality.get("goodwill_to_equity")
    if goodwill_ratio is not None and goodwill_ratio > 0.3:
        flags.append(
            {
                "severity": "medium",
                "title": "商誉占净资产偏高",
                "detail": "商誉占比偏高时，未来减值风险需要重点跟踪。",
            }
        )

    if profitability.get("roe") is not None and profitability["roe"] < 8:
        flags.append(
            {
                "severity": "medium",
                "title": "ROE 偏低",
                "detail": "股东回报率偏弱，盈利效率需要进一步观察。",
            }
        )

    if growth.get("revenue_growth_trend") == "declining":
        flags.append(
            {
                "severity": "medium",
                "title": "营收增速下滑",
                "detail": "营收趋势转弱，后续景气度和竞争格局值得继续跟踪。",
            }
        )

    if valuation.get("relative_valuation") == "expensive":
        flags.append(
            {
                "severity": "medium",
                "title": "估值偏高",
                "detail": "当前估值高于同行中位数，买入安全边际有限。",
            }
        )

    return flags


def _score_financial_quality(financial_quality: dict[str, Any]) -> int:
    score = 3
    cash_conversion = financial_quality.get("cash_conversion_ratio")
    if cash_conversion is not None:
        if cash_conversion >= 1.0:
            score += 1
        elif cash_conversion < 0.8:
            score -= 2

    debt_to_asset = financial_quality.get("debt_to_asset")
    if debt_to_asset is not None:
        if debt_to_asset <= 0.4:
            score += 1
        elif debt_to_asset > 0.6:
            score -= 1

    if (financial_quality.get("receivables_vs_revenue_gap") or 0) > 0.15:
        score -= 1
    if (financial_quality.get("inventory_vs_revenue_gap") or 0) > 0.15:
        score -= 1
    if (financial_quality.get("goodwill_to_equity") or 0) > 0.3:
        score -= 1
    return _clamp_score(score)


def _score_profitability(profitability: dict[str, Any]) -> int:
    score = 2
    roe = profitability.get("roe")
    gross_margin = profitability.get("gross_margin")
    net_margin = profitability.get("net_margin")
    if roe is not None:
        if roe >= 20:
            score += 2
        elif roe >= 12:
            score += 1
    if gross_margin is not None:
        if gross_margin >= 50:
            score += 1
    if net_margin is not None:
        if net_margin >= 15:
            score += 1
    return _clamp_score(score)


def _score_growth(growth: dict[str, Any]) -> int:
    trend = growth.get("revenue_growth_trend")
    mapping = {
        "strong": 5,
        "moderate": 4,
        "weak": 3,
        "declining": 2,
        "unknown": 3,
        None: 3,
    }
    return mapping.get(trend, 3)


def _score_valuation(valuation: dict[str, Any]) -> int:
    relative_valuation = valuation.get("relative_valuation")
    score = {
        "cheap": 5,
        "fair": 3,
        "expensive": 2,
        "unknown": 3,
        None: 3,
    }.get(relative_valuation, 3)
    margin_of_safety = valuation.get("margin_of_safety")
    if margin_of_safety is not None:
        if margin_of_safety >= 0.2:
            score += 1
    return _clamp_score(score)


def _score_risk(risk_flags: list[dict[str, str]]) -> int:
    severity_penalty = {"low": 0.5, "medium": 1.0, "high": 2.0}
    penalty = sum(severity_penalty.get(flag["severity"], 0) for flag in risk_flags)
    return _clamp_score(round(5 - penalty))


def _financial_reason(financial_quality: dict[str, Any]) -> str:
    cash_conversion = financial_quality.get("cash_conversion_ratio")
    if cash_conversion is not None and cash_conversion >= 1:
        return "经营现金流与净利润匹配度较好，财务质量较强。"
    if cash_conversion is not None and cash_conversion < 0.8:
        return "经营现金流弱于净利润，利润质量需要提高警惕。"
    return "财务质量整体可接受，但仍需持续跟踪现金流与负债结构。"


def _profitability_reason(profitability: dict[str, Any]) -> str:
    roe = profitability.get("roe")
    if roe is not None and roe >= 20:
        return "ROE 表现优秀，盈利能力在行业中通常具备优势。"
    return "盈利能力整体尚可，但需要继续观察利润率稳定性。"


def _growth_reason(growth: dict[str, Any]) -> str:
    trend = growth.get("revenue_growth_trend")
    if trend == "strong":
        return "营收与利润增长强劲。"
    if trend == "moderate":
        return "增长稳健，但未必处于高速扩张阶段。"
    if trend == "declining":
        return "增长趋势转弱，需要谨慎判断后续持续性。"
    return "增长信号中性，仍需结合更多季度数据观察。"


def _valuation_reason(valuation: dict[str, Any]) -> str:
    relative_valuation = valuation.get("relative_valuation")
    if relative_valuation == "cheap":
        return "相对同行来看估值偏便宜。"
    if relative_valuation == "expensive":
        return "相对同行来看估值偏高，安全边际有限。"
    return "相对同行来看估值大体处于合理区间。"


def _risk_reason(risk_flags: list[dict[str, str]]) -> str:
    if not risk_flags:
        return "当前未发现突出的高等级财务红旗。"
    if any(flag["severity"] == "high" for flag in risk_flags):
        return "存在需要重点跟踪的高等级风险信号。"
    return "存在一定风险信号，但整体仍可持续跟踪。"


def _clamp_score(value: int) -> int:
    return max(1, min(5, value))
