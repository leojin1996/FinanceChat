"""Data acquisition for the fundamental analyzer."""

from __future__ import annotations

import os
from typing import Any

import pandas as pd

try:
    import akshare as ak
except ImportError:  # pragma: no cover - exercised through runtime environment
    ak = None

try:
    import tushare as ts
except ImportError:  # pragma: no cover - exercised through runtime environment
    ts = None

from python_tools.tools.fundamental_analyzer_resolvers import ResolvedCompany


def _empty_frame() -> pd.DataFrame:
    return pd.DataFrame()


class FundamentalAnalyzerDataClient:
    def __init__(
        self,
        tushare_token: str | None = None,
        tushare_client: Any | None = None,
        ak_module: Any | None = None,
    ):
        self._tushare_token = (tushare_token or os.getenv("TUSHARE_TOKEN", "")).strip()
        self._tushare_client = tushare_client if tushare_client is not None else self._build_tushare_client()
        self._ak_module = ak_module if ak_module is not None else ak

    def fetch_company_bundle(self, company: ResolvedCompany) -> dict[str, Any]:
        bundle: dict[str, Any] = {
            "company_profile": {},
            "income": _empty_frame(),
            "cashflow": _empty_frame(),
            "balancesheet": _empty_frame(),
            "fina_indicator": _empty_frame(),
            "daily_basic": _empty_frame(),
            "peers": _empty_frame(),
            "providers": {},
            "notes": [],
        }

        self._fetch_from_tushare(company, bundle)
        self._fill_from_akshare(company, bundle)
        self._ensure_company_profile(company, bundle)
        return bundle

    def _build_tushare_client(self) -> Any | None:
        if ts is None or not self._tushare_token:
            return None
        try:
            return ts.pro_api(self._tushare_token)
        except Exception:
            return None

    def _fetch_from_tushare(self, company: ResolvedCompany, bundle: dict[str, Any]) -> None:
        if self._tushare_client is None or company.ts_code is None:
            bundle["notes"].append("Tushare Pro unavailable or token missing; falling back to AkShare where possible.")
            return

        daily_basic = self._safe_tushare_call("daily_basic", ts_code=company.ts_code, limit=60)
        income = self._safe_tushare_call("income", ts_code=company.ts_code, limit=8)
        cashflow = self._safe_tushare_call("cashflow", ts_code=company.ts_code, limit=8)
        balancesheet = self._safe_tushare_call("balancesheet", ts_code=company.ts_code, limit=8)
        fina_indicator = self._safe_tushare_call("fina_indicator", ts_code=company.ts_code, limit=8)

        if not daily_basic.empty:
            bundle["daily_basic"] = daily_basic
            bundle["providers"]["valuation"] = "tushare"
        if not income.empty:
            bundle["income"] = income
            bundle["providers"]["income"] = "tushare"
        if not cashflow.empty:
            bundle["cashflow"] = cashflow
            bundle["providers"]["cashflow"] = "tushare"
        if not balancesheet.empty:
            bundle["balancesheet"] = balancesheet
            bundle["providers"]["balancesheet"] = "tushare"
        if not fina_indicator.empty:
            bundle["fina_indicator"] = fina_indicator
            bundle["providers"]["fina_indicator"] = "tushare"

        peer_candidates = self._safe_tushare_call(
            "stock_basic",
            exchange="",
            list_status="L",
            fields="ts_code,symbol,name,industry,exchange",
        )
        if not peer_candidates.empty and company.industry:
            same_industry = peer_candidates[peer_candidates.get("industry", pd.Series(dtype=str)) == company.industry]
            same_industry = same_industry[same_industry.get("ts_code", pd.Series(dtype=str)) != company.ts_code].head(3)
            peer_rows: list[dict[str, Any]] = []
            for _, row in same_industry.iterrows():
                peer_ts_code = str(row.get("ts_code", "")).strip()
                latest_daily = self._safe_tushare_call("daily_basic", ts_code=peer_ts_code, limit=1)
                latest_indicator = self._safe_tushare_call("fina_indicator", ts_code=peer_ts_code, limit=1)
                peer_rows.append(
                    {
                        "name": str(row.get("name", "")).strip(),
                        "pe_ttm": _frame_value(latest_daily, ["pe_ttm"]),
                        "pb": _frame_value(latest_daily, ["pb"]),
                        "roe": _frame_value(latest_indicator, ["roe"]),
                        "gross_margin": _frame_value(latest_indicator, ["grossprofit_margin"]),
                    }
                )
            if peer_rows:
                bundle["peers"] = pd.DataFrame(peer_rows)
                bundle["providers"]["peers"] = "tushare"

    def _fill_from_akshare(self, company: ResolvedCompany, bundle: dict[str, Any]) -> None:
        if self._ak_module is None:
            return

        if bundle["daily_basic"].empty:
            try:
                spot = self._ak_module.stock_zh_a_spot_em()
                symbol_column = "代码" if "代码" in spot.columns else None
                if symbol_column is not None:
                    filtered = spot[spot[symbol_column].astype(str).str.strip() == company.code]
                    if not filtered.empty:
                        bundle["daily_basic"] = filtered.head(1).copy()
                        bundle["providers"]["valuation"] = bundle["providers"].get("valuation", "akshare")
                        bundle["notes"].append("Used AkShare spot data for current valuation snapshot.")
            except Exception as error:
                bundle["notes"].append(f"AkShare valuation fallback failed: {error}")

        if bundle["fina_indicator"].empty:
            try:
                indicator = self._ak_module.stock_financial_analysis_indicator(symbol=company.code, start_year="2020")
                if not indicator.empty:
                    bundle["fina_indicator"] = indicator
                    bundle["providers"]["fina_indicator"] = bundle["providers"].get("fina_indicator", "akshare")
                    bundle["notes"].append("Used AkShare financial indicators as fallback.")
            except Exception as error:
                bundle["notes"].append(f"AkShare indicator fallback failed: {error}")

    def _ensure_company_profile(self, company: ResolvedCompany, bundle: dict[str, Any]) -> None:
        if bundle["company_profile"]:
            return
        industry = company.industry or "A股"
        bundle["company_profile"] = {
            "businessSummary": f"{company.name} 属于 {industry} 行业，公司画像基于当前可获取的公开财务数据生成。",
            "industryPosition": f"{industry} 行业可比公司之一。",
            "businessModel": "业务模式需结合更详细公司资料进一步补充。",
            "competitiveMoats": ["品牌/渠道/规模等竞争优势需结合更多资料确认。"],
        }
        bundle["providers"]["companyProfile"] = bundle["providers"].get("companyProfile", "derived")

    def _safe_tushare_call(self, method_name: str, **kwargs: Any) -> pd.DataFrame:
        if self._tushare_client is None:
            return _empty_frame()
        try:
            method = getattr(self._tushare_client, method_name)
        except AttributeError:
            return _empty_frame()
        try:
            result = method(**kwargs)
        except Exception:
            return _empty_frame()
        if not isinstance(result, pd.DataFrame):
            return _empty_frame()
        return result


def _frame_value(frame: pd.DataFrame, columns: list[str]) -> float | None:
    if frame.empty:
        return None
    for column in columns:
        if column in frame.columns:
            value = pd.to_numeric(frame.iloc[0][column], errors="coerce")
            if pd.notna(value):
                return float(value)
    return None
