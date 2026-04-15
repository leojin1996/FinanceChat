"""Resolve user-facing names/codes into AkShare-ready symbols."""

from __future__ import annotations

from dataclasses import dataclass, field
import re
import unicodedata
from typing import Any, Callable

import akshare as ak
import pandas as pd


def _normalize_text(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value).strip().upper()
    return re.sub(r"[\s\-_./]+", "", normalized)


@dataclass(frozen=True)
class CatalogEntry:
    code: str
    display_name: str
    akshare_symbol: str
    aliases: tuple[str, ...] = ()
    metadata: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class AkshareResolvedQuery:
    market: str
    query: str
    code: str
    display_name: str
    akshare_symbol: str
    metadata: dict[str, str] = field(default_factory=dict)


class AkshareResolutionError(Exception):
    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


def _first_string(row: pd.Series, columns: list[str]) -> str:
    for column in columns:
        if column in row and pd.notna(row[column]):
            value = str(row[column]).strip()
            if value:
                return value
    return ""


class AkshareResolver:
    def __init__(self, catalog_loaders: dict[str, Callable[[], pd.DataFrame]] | None = None):
        self.catalog_loaders = catalog_loaders or {}
        self._catalog_cache: dict[str, list[CatalogEntry]] = {}

    def resolve(self, market: str, query: str) -> AkshareResolvedQuery:
        query = query.strip()
        if not query:
            raise AkshareResolutionError("akshare_symbol_resolution_failed", "Query is required for this market action.")

        entries = self._entries_for_market(market)
        query_key = _normalize_text(query)

        def matches(entry: CatalogEntry) -> list[str]:
            return [_normalize_text(entry.code), _normalize_text(entry.display_name), *[_normalize_text(alias) for alias in entry.aliases]]

        exact = [entry for entry in entries if query_key in matches(entry)]
        if len({entry.code for entry in exact}) == 1 and exact:
            entry = exact[0]
            return AkshareResolvedQuery(market, query, entry.code, entry.display_name, entry.akshare_symbol, entry.metadata)
        if len({entry.code for entry in exact}) > 1:
            raise AkshareResolutionError(
                "akshare_symbol_resolution_ambiguous",
                f"Multiple {market} matches found for {query}.",
                {"query": query, "matches": [entry.display_name for entry in exact[:10]]},
            )

        fuzzy = [entry for entry in entries if any(query_key in candidate or candidate in query_key for candidate in matches(entry) if candidate)]
        if len({entry.code for entry in fuzzy}) == 1 and fuzzy:
            entry = fuzzy[0]
            return AkshareResolvedQuery(market, query, entry.code, entry.display_name, entry.akshare_symbol, entry.metadata)
        if len({entry.code for entry in fuzzy}) > 1:
            raise AkshareResolutionError(
                "akshare_symbol_resolution_ambiguous",
                f"Multiple {market} matches found for {query}.",
                {"query": query, "matches": [entry.display_name for entry in fuzzy[:10]]},
            )
        raise AkshareResolutionError(
            "akshare_symbol_resolution_failed",
            f"Could not resolve {market} query: {query}.",
            {"query": query, "market": market},
        )

    def _entries_for_market(self, market: str) -> list[CatalogEntry]:
        if market in self._catalog_cache:
            return self._catalog_cache[market]

        if market == "forex":
            entries = [
                CatalogEntry("USD", "美元", "美元", ("USD", "US DOLLAR")),
                CatalogEntry("EUR", "欧元", "欧元", ("EUR",)),
                CatalogEntry("GBP", "英镑", "英镑", ("GBP",)),
                CatalogEntry("JPY", "日元", "日元", ("JPY",)),
                CatalogEntry("HKD", "港币", "港币", ("HKD",)),
                CatalogEntry("AUD", "澳大利亚元", "澳大利亚元", ("AUD",)),
                CatalogEntry("CAD", "加拿大元", "加拿大元", ("CAD",)),
                CatalogEntry("CHF", "瑞士法郎", "瑞士法郎", ("CHF",)),
                CatalogEntry("SGD", "新加坡元", "新加坡元", ("SGD",)),
            ]
        else:
            loader = self.catalog_loaders.get(market) or self._default_loader(market)
            frame = loader()
            entries = self._entries_from_frame(market, frame)

        self._catalog_cache[market] = entries
        return entries

    def _default_loader(self, market: str) -> Callable[[], pd.DataFrame]:
        mapping: dict[str, Callable[[], pd.DataFrame]] = {
            "stock": ak.stock_zh_a_spot_em,
            "industry_board": ak.stock_board_industry_name_em,
            "concept_board": ak.stock_board_concept_name_em,
            "etf": ak.fund_etf_spot_em,
            "convertible_bond": ak.bond_zh_hs_cov_spot,
            "futures": ak.futures_display_main_sina,
            "option": ak.option_current_em,
        }
        if market not in mapping:
            raise AkshareResolutionError("akshare_symbol_resolution_failed", f"Unsupported resolver market: {market}.")
        return mapping[market]

    def _entries_from_frame(self, market: str, frame: pd.DataFrame) -> list[CatalogEntry]:
        entries: list[CatalogEntry] = []
        if market == "stock":
            for _, row in frame.iterrows():
                code = _first_string(row, ["代码", "symbol", "证券代码"])
                name = _first_string(row, ["名称", "name", "证券简称"])
                if code and name:
                    exchange = "sh" if code.startswith(("5", "6", "9")) else "sz"
                    entries.append(CatalogEntry(code, name, code, metadata={"exchange": exchange}))
        elif market in {"industry_board", "concept_board"}:
            for _, row in frame.iterrows():
                name = _first_string(row, ["板块名称", "名称", "name"])
                if name:
                    entries.append(CatalogEntry(name, name, name))
        elif market == "etf":
            for _, row in frame.iterrows():
                code = _first_string(row, ["代码", "symbol"])
                name = _first_string(row, ["名称", "name"])
                if code and name:
                    entries.append(CatalogEntry(code, name, code))
        elif market == "convertible_bond":
            for _, row in frame.iterrows():
                code = _first_string(row, ["symbol", "代码"])
                name = _first_string(row, ["name", "名称"])
                if code and name:
                    entries.append(CatalogEntry(code, name, code))
        elif market == "futures":
            for _, row in frame.iterrows():
                code = _first_string(row, ["symbol", "代码"])
                name = _first_string(row, ["name", "名称", "合约"])
                if code or name:
                    entries.append(CatalogEntry(code or name, name or code, name or code, aliases=(code,) if code else ()))
        elif market == "option":
            for _, row in frame.iterrows():
                code = _first_string(row, ["代码", "期权代码", "symbol"])
                name = _first_string(row, ["名称", "期权名称", "name"])
                if code or name:
                    entries.append(CatalogEntry(code or name, name or code, code or name))
        return entries
