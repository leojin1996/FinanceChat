"""Metric and valuation calculations for the fundamental analyzer."""

from __future__ import annotations

from statistics import median
from typing import Any

import pandas as pd


def build_analysis_metrics(bundle: dict[str, Any]) -> dict[str, Any]:
    income = bundle.get("income", pd.DataFrame())
    cashflow = bundle.get("cashflow", pd.DataFrame())
    balancesheet = bundle.get("balancesheet", pd.DataFrame())
    fina_indicator = bundle.get("fina_indicator", pd.DataFrame())
    daily_basic = bundle.get("daily_basic", pd.DataFrame())
    peers = bundle.get("peers", pd.DataFrame())

    latest_income = _latest_row(income)
    latest_cashflow = _latest_row(cashflow)
    latest_balance = _latest_row(balancesheet)
    latest_indicator = _latest_row(fina_indicator)
    latest_daily = _latest_row(daily_basic)

    operating_cashflow = _value(latest_cashflow, ["n_cashflow_act", "经营活动产生的现金流量净额"])
    net_income = _value(latest_income, ["n_income", "net_profit", "净利润"])
    total_assets = _value(latest_balance, ["total_assets", "资产总计"])
    total_liab = _value(latest_balance, ["total_liab", "负债合计"])
    goodwill = _value(latest_balance, ["goodwill", "商誉"])
    total_equity = None
    if total_assets is not None and total_liab is not None:
        total_equity = total_assets - total_liab

    financial_quality = {
        "cash_conversion_ratio": safe_div(operating_cashflow, net_income),
        "debt_to_asset": safe_div(total_liab, total_assets),
        "goodwill_to_equity": safe_div(goodwill, total_equity),
        "receivables_vs_revenue_gap": _growth_gap(
            income,
            ["accounts_receiv", "应收账款"],
            ["revenue", "营业总收入", "营业收入"],
        ),
        "inventory_vs_revenue_gap": _growth_gap(
            income,
            ["inventories", "存货"],
            ["revenue", "营业总收入", "营业收入"],
        ),
        "free_cash_flow": _free_cash_flow(latest_cashflow),
    }

    profitability = {
        "roe": _value(latest_indicator, ["roe", "净资产收益率"]),
        "gross_margin": _value(latest_indicator, ["grossprofit_margin", "gross_margin", "销售毛利率"]),
        "net_margin": _value(latest_indicator, ["netprofit_margin", "net_margin", "销售净利率"]),
    }
    profitability["gross_margin_trend"] = _trend_label(_series(income, ["grossprofit_margin", "gross_margin", "销售毛利率"]))

    growth = {
        "revenue_growth_trend": summarize_growth_series(_series(income, ["revenue", "营业总收入", "营业收入"])),
        "net_income_growth_trend": summarize_growth_series(_series(income, ["n_income", "net_profit", "净利润"])),
    }

    current_pe = _value(latest_daily, ["pe_ttm", "市盈率-动态", "pe"])
    current_pb = _value(latest_daily, ["pb", "市净率"])
    current_ps = _value(latest_daily, ["ps_ttm", "市销率", "ps"])
    current_price = _value(latest_daily, ["close", "收盘", "最新价", "现价"])
    peer_summary = _build_peer_summary(peers)
    dcf = _build_dcf(operating_cashflow, latest_cashflow, _growth_rate_from_series(_series(income, ["revenue", "营业总收入", "营业收入"])))
    margin_of_safety = None
    if current_price is not None and dcf["available"]:
        midpoint = (dcf["value_low"] + dcf["value_high"]) / 2
        margin_of_safety = safe_div(midpoint - current_price, current_price)

    valuation = {
        "current_pe": current_pe,
        "current_pb": current_pb,
        "current_ps": current_ps,
        "current_price": current_price,
        "relative_valuation": _relative_valuation(current_pe, peer_summary.get("peerMedianPe")),
        "margin_of_safety": margin_of_safety,
        "dcf": dcf,
        "assumptions": dcf["assumptions"],
    }

    return {
        "financial_quality": financial_quality,
        "profitability": profitability,
        "growth": growth,
        "valuation": valuation,
        "peer_comparison": peer_summary,
    }


def summarize_growth_series(values: list[float]) -> str:
    growth_rate = _growth_rate_from_series(values)
    if growth_rate is None:
        return "unknown"
    if growth_rate >= 0.40:
        return "strong"
    if growth_rate >= 0.05:
        return "moderate"
    if growth_rate >= 0:
        return "weak"
    return "declining"


def safe_div(numerator: float | None, denominator: float | None) -> float | None:
    if numerator is None or denominator in {None, 0}:
        return None
    return float(numerator) / float(denominator)


def _latest_row(frame: pd.DataFrame) -> pd.Series | None:
    if not isinstance(frame, pd.DataFrame) or frame.empty:
        return None
    return frame.iloc[0]


def _value(row: pd.Series | None, aliases: list[str]) -> float | None:
    if row is None:
        return None
    for alias in aliases:
        if alias in row.index:
            numeric = pd.to_numeric(row[alias], errors="coerce")
            if pd.notna(numeric):
                return float(numeric)
    return None


def _series(frame: pd.DataFrame, aliases: list[str]) -> list[float]:
    if not isinstance(frame, pd.DataFrame) or frame.empty:
        return []
    for alias in aliases:
        if alias in frame.columns:
            values = pd.to_numeric(frame[alias], errors="coerce").dropna().astype(float).tolist()
            if values:
                return values
    return []


def _growth_rate_from_series(values: list[float]) -> float | None:
    if len(values) < 2:
        return None
    latest = values[0]
    oldest = values[-1]
    if oldest in {0, None}:
        return None
    return (float(latest) - float(oldest)) / abs(float(oldest))


def _growth_gap(frame: pd.DataFrame, asset_aliases: list[str], revenue_aliases: list[str]) -> float | None:
    asset_series = _series(frame, asset_aliases)
    revenue_series = _series(frame, revenue_aliases)
    asset_growth = _growth_rate_from_series(asset_series)
    revenue_growth = _growth_rate_from_series(revenue_series)
    if asset_growth is None or revenue_growth is None:
        return None
    return asset_growth - revenue_growth


def _free_cash_flow(row: pd.Series | None) -> float | None:
    if row is None:
        return None
    operating_cashflow = _value(row, ["n_cashflow_act", "经营活动产生的现金流量净额"])
    capex = _value(row, ["capex", "购建固定资产、无形资产和其他长期资产支付的现金"])
    if operating_cashflow is None:
        return None
    if capex is None:
        return operating_cashflow * 0.85
    return operating_cashflow - capex


def _build_peer_summary(peers: pd.DataFrame) -> dict[str, Any]:
    if not isinstance(peers, pd.DataFrame) or peers.empty:
        return {
            "selectedPeers": [],
            "peerMedianPe": None,
            "peerMedianPb": None,
            "relativePosition": "peer data unavailable",
        }

    pe_values = [float(value) for value in pd.to_numeric(peers.get("pe_ttm"), errors="coerce").dropna().tolist()]
    pb_values = [float(value) for value in pd.to_numeric(peers.get("pb"), errors="coerce").dropna().tolist()]
    return {
        "selectedPeers": peers.get("name", pd.Series(dtype=str)).astype(str).tolist(),
        "peerMedianPe": median(pe_values) if pe_values else None,
        "peerMedianPb": median(pb_values) if pb_values else None,
        "relativePosition": "comparable peers loaded",
        "peerRows": peers.fillna("").to_dict("records"),
    }


def _relative_valuation(current_pe: float | None, peer_median_pe: float | None) -> str:
    if current_pe is None or peer_median_pe in {None, 0}:
        return "unknown"
    ratio = current_pe / peer_median_pe
    if ratio >= 1.15:
        return "expensive"
    if ratio <= 0.85:
        return "cheap"
    return "fair"


def _build_dcf(operating_cashflow: float | None, cashflow_row: pd.Series | None, growth_rate: float | None) -> dict[str, Any]:
    assumptions = ["折现率 10%", "永续增长率 3%"]
    fcf_base = _free_cash_flow(cashflow_row)
    if fcf_base is None or fcf_base <= 0:
        return {
            "available": False,
            "value_low": None,
            "value_high": None,
            "assumptions": assumptions + ["现金流不足，无法可靠估算 DCF。"],
        }

    effective_growth = min(max(growth_rate or 0.08, 0.03), 0.15)
    discount_rate = 0.10
    terminal_growth = 0.03
    low = _simple_dcf(fcf_base, max(effective_growth - 0.02, 0.02), terminal_growth, discount_rate)
    high = _simple_dcf(fcf_base, min(effective_growth + 0.02, 0.18), terminal_growth, discount_rate)
    return {
        "available": True,
        "value_low": round(low, 2),
        "value_high": round(high, 2),
        "assumptions": assumptions + [f"初始增长率 {round(effective_growth * 100, 1)}%"],
    }


def _simple_dcf(fcf_base: float, growth_rate: float, terminal_growth: float, discount_rate: float, years: int = 10) -> float:
    discounted_fcfs = []
    for year in range(1, years + 1):
        fcf = fcf_base * ((1 + growth_rate) ** year)
        discounted_fcfs.append(fcf / ((1 + discount_rate) ** year))
    terminal_fcf = fcf_base * ((1 + growth_rate) ** years)
    terminal_value = (terminal_fcf * (1 + terminal_growth)) / max(discount_rate - terminal_growth, 0.01)
    terminal_present_value = terminal_value / ((1 + discount_rate) ** years)
    return float(sum(discounted_fcfs) + terminal_present_value)


def _trend_label(values: list[float]) -> str:
    if len(values) < 2:
        return "unknown"
    return summarize_growth_series(values)
