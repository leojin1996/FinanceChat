"""Resolve A-share company names and codes for the fundamental analyzer."""

from __future__ import annotations

from dataclasses import dataclass
import os
import re
import unicodedata
from typing import Any, Callable

import pandas as pd

try:
    import akshare as ak
except ImportError:  # pragma: no cover - exercised through runtime environment
    ak = None

try:
    import tushare as ts
except ImportError:  # pragma: no cover - exercised through runtime environment
    ts = None


def _normalize_text(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value).strip().upper()
    return re.sub(r"[\s\-_./]+", "", normalized)


def _empty_catalog() -> pd.DataFrame:
    return pd.DataFrame(columns=["symbol", "ts_code", "name", "industry", "exchange"])


@dataclass(frozen=True)
class ResolvedCompany:
    market: str
    query: str
    code: str
    ts_code: str | None
    name: str
    exchange: str | None
    industry: str | None


class FundamentalAnalyzerResolutionError(Exception):
    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


class FundamentalAnalyzerResolver:
    def __init__(
        self,
        tushare_search: Callable[[], pd.DataFrame] | None = None,
        akshare_search: Callable[[], pd.DataFrame] | None = None,
    ):
        self._tushare_search = tushare_search
        self._akshare_search = akshare_search
        self._catalog_cache: pd.DataFrame | None = None

    def resolve(self, query: str, market: str) -> ResolvedCompany:
        cleaned_query = query.strip()
        if not cleaned_query:
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_invalid_arguments",
                "Query is required for fundamental analysis.",
            )
        if market != "cn_stock":
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_market_not_supported",
                f"Unsupported market: {market}.",
                {"market": market},
            )

        catalog = self._load_cn_catalog()
        if catalog.empty:
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_company_resolution_failed",
                f"Could not resolve company: {cleaned_query}.",
                {"query": cleaned_query, "market": market},
            )

        query_key = _normalize_text(cleaned_query)
        candidates = catalog.copy()
        candidates["_symbol_key"] = candidates["symbol"].astype(str).map(_normalize_text)
        candidates["_ts_code_key"] = candidates["ts_code"].astype(str).map(_normalize_text)
        candidates["_name_key"] = candidates["name"].astype(str).map(_normalize_text)

        exact = candidates[
            (candidates["_symbol_key"] == query_key)
            | (candidates["_ts_code_key"] == query_key)
            | (candidates["_name_key"] == query_key)
        ]
        if exact.empty:
            exact = candidates[
                candidates["_symbol_key"].str.contains(query_key, na=False)
                | candidates["_name_key"].str.contains(query_key, na=False)
                | candidates["_ts_code_key"].str.contains(query_key, na=False)
            ]

        if exact.empty:
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_company_resolution_failed",
                f"Could not resolve company: {cleaned_query}.",
                {"query": cleaned_query, "market": market},
            )

        unique_codes = exact["symbol"].astype(str).str.strip().unique().tolist()
        if len(unique_codes) > 1:
            raise FundamentalAnalyzerResolutionError(
                "fundamental_analyzer_company_resolution_ambiguous",
                f"Multiple companies matched: {cleaned_query}.",
                {"query": cleaned_query, "matches": exact["name"].astype(str).head(10).tolist()},
            )

        row = exact.iloc[0]
        ts_code = str(row.get("ts_code", "")).strip() or None
        exchange = str(row.get("exchange", "")).strip() or _exchange_from_code(str(row["symbol"]).strip())
        return ResolvedCompany(
            market=market,
            query=cleaned_query,
            code=str(row["symbol"]).strip(),
            ts_code=ts_code,
            name=str(row["name"]).strip(),
            exchange=exchange,
            industry=str(row.get("industry", "")).strip() or None,
        )

    def _load_cn_catalog(self) -> pd.DataFrame:
        if self._catalog_cache is not None:
            return self._catalog_cache

        try:
            tushare_catalog = self._load_tushare_catalog()
        except Exception:
            tushare_catalog = _empty_catalog()

        if not tushare_catalog.empty:
            self._catalog_cache = _prepare_catalog(tushare_catalog)
            return self._catalog_cache

        akshare_catalog = self._load_akshare_catalog()
        if akshare_catalog.empty:
            self._catalog_cache = _empty_catalog()
            return self._catalog_cache

        self._catalog_cache = _prepare_catalog(akshare_catalog)
        return self._catalog_cache

    def _load_tushare_catalog(self) -> pd.DataFrame:
        if self._tushare_search is not None:
            return _normalize_catalog_frame(self._tushare_search())

        if ts is None:
            return _empty_catalog()

        token = os.getenv("TUSHARE_TOKEN", "").strip()
        if not token:
            return _empty_catalog()

        pro = ts.pro_api(token)
        frame = pro.stock_basic(exchange="", list_status="L", fields="symbol,ts_code,name,industry,exchange")
        return _normalize_catalog_frame(frame)

    def _load_akshare_catalog(self) -> pd.DataFrame:
        if self._akshare_search is not None:
            return _normalize_catalog_frame(self._akshare_search())

        if ak is None:
            return _empty_catalog()

        frame = ak.stock_zh_a_spot_em()
        normalized = pd.DataFrame(
            {
                "symbol": frame.get("代码", pd.Series(dtype=str)).astype(str),
                "ts_code": frame.get("代码", pd.Series(dtype=str)).astype(str).map(_ts_code_from_symbol),
                "name": frame.get("名称", pd.Series(dtype=str)).astype(str),
                "industry": pd.Series([""] * len(frame), dtype=str),
                "exchange": frame.get("代码", pd.Series(dtype=str)).astype(str).map(_exchange_from_code),
            }
        )
        return _normalize_catalog_frame(normalized)


def _normalize_catalog_frame(frame: pd.DataFrame) -> pd.DataFrame:
    if frame.empty:
        return _empty_catalog()

    normalized = pd.DataFrame()
    normalized["symbol"] = _first_present(frame, ["symbol", "代码", "证券代码"])
    normalized["ts_code"] = _first_present(frame, ["ts_code"])
    normalized["name"] = _first_present(frame, ["name", "名称", "证券简称"])
    normalized["industry"] = _first_present(frame, ["industry", "行业"])
    normalized["exchange"] = _first_present(frame, ["exchange", "交易所"])

    normalized["symbol"] = normalized["symbol"].fillna("").astype(str)
    normalized["ts_code"] = normalized["ts_code"].fillna("").astype(str)
    normalized["name"] = normalized["name"].fillna("").astype(str)
    normalized["industry"] = normalized["industry"].fillna("").astype(str)
    normalized["exchange"] = normalized["exchange"].fillna("").astype(str)

    missing_ts_code = normalized["ts_code"].str.strip() == ""
    normalized.loc[missing_ts_code, "ts_code"] = normalized.loc[missing_ts_code, "symbol"].map(_ts_code_from_symbol)

    missing_exchange = normalized["exchange"].str.strip() == ""
    normalized.loc[missing_exchange, "exchange"] = normalized.loc[missing_exchange, "symbol"].map(_exchange_from_code)

    return normalized[["symbol", "ts_code", "name", "industry", "exchange"]]


def _prepare_catalog(frame: pd.DataFrame) -> pd.DataFrame:
    catalog = frame.copy()
    catalog["symbol"] = catalog["symbol"].astype(str).str.strip()
    catalog["ts_code"] = catalog["ts_code"].astype(str).str.strip()
    catalog["name"] = catalog["name"].astype(str).str.strip()
    catalog = catalog[catalog["symbol"].astype(bool) & catalog["name"].astype(bool)]
    catalog = catalog.drop_duplicates(subset=["symbol"], keep="first")
    return catalog[["symbol", "ts_code", "name", "industry", "exchange"]].reset_index(drop=True)


def _first_present(frame: pd.DataFrame, columns: list[str]) -> pd.Series:
    for column in columns:
        if column in frame.columns:
            return frame[column]
    return pd.Series([""] * len(frame), dtype=str)


def _exchange_from_code(code: str) -> str:
    cleaned = str(code).strip()
    return "SSE" if cleaned.startswith(("5", "6", "9")) else "SZSE"


def _ts_code_from_symbol(symbol: str) -> str:
    cleaned = str(symbol).strip()
    if not cleaned:
        return ""
    suffix = "SH" if cleaned.startswith(("5", "6", "9")) else "SZ"
    return f"{cleaned}.{suffix}"
