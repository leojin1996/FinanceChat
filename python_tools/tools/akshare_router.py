"""AkShare market router for the FinanceChat sidecar."""

from __future__ import annotations

from datetime import datetime
import re
from typing import Any
import unicodedata

import akshare as ak
import pandas as pd

from python_tools.models import AkshareToolRequest, AkshareToolResponsePayload, err_response
from python_tools.tools.akshare_formatters import format_akshare_result
from python_tools.tools.akshare_resolvers import AkshareResolutionError, AkshareResolver, AkshareResolvedQuery


def _today_yyyymmdd() -> str:
    return datetime.now().strftime("%Y%m%d")


def _quarter_end_yyyymmdd() -> str:
    now = datetime.now()
    quarter = ((now.month - 1) // 3 + 1) * 3
    month = f"{quarter:02d}"
    day = "31" if quarter in {3, 12} else "30"
    return f"{now.year}{month}{day}"


def _require_query(req: AkshareToolRequest) -> str:
    query = req.query.strip()
    if not query:
        raise ValueError("Query is required for this market action.")
    return query


def _stock_exchange(code: str) -> str:
    return "sh" if code.startswith(("5", "6", "9")) else "sz"


def _prefixed_symbol(code: str) -> str:
    return f"{_stock_exchange(code)}{code}"


def _normalize_lookup(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", str(value)).strip().upper()
    return re.sub(r"[\s\-_./]+", "", normalized)


def _first_string(row: pd.Series, columns: list[str]) -> str:
    for column in columns:
        if column in row and pd.notna(row[column]):
            value = str(row[column]).strip()
            if value:
                return value
    return ""


def _stock_resolved_query(query: str, code: str, display_name: str) -> AkshareResolvedQuery:
    return AkshareResolvedQuery(
        market="stock",
        query=query,
        code=code,
        display_name=display_name,
        akshare_symbol=code,
        metadata={"exchange": _stock_exchange(code)},
    )


def _resolve_stock_from_code_name_table(query: str, ak_module: Any) -> AkshareResolvedQuery | None:
    if not hasattr(ak_module, "stock_info_a_code_name"):
        return None

    frame = ak_module.stock_info_a_code_name()
    if not isinstance(frame, pd.DataFrame) or frame.empty:
        return None

    query_key = _normalize_lookup(query)
    candidates: list[tuple[str, str]] = []
    for _, row in frame.iterrows():
        code = _first_string(row, ["code", "代码", "symbol", "证券代码"])
        name = _first_string(row, ["name", "名称", "证券简称"])
        if code and name:
            candidates.append((code, name))

    exact = [
        (code, name)
        for code, name in candidates
        if query_key in {_normalize_lookup(code), _normalize_lookup(name)}
    ]
    exact_codes = {code for code, _ in exact}
    if len(exact_codes) == 1 and exact:
        code, name = exact[0]
        return _stock_resolved_query(query, code, name)
    if len(exact_codes) > 1:
        raise AkshareResolutionError(
            "akshare_symbol_resolution_ambiguous",
            f"Multiple stock matches found for {query}.",
            {"query": query, "matches": [name for _, name in exact[:10]]},
        )

    fuzzy = [
        (code, name)
        for code, name in candidates
        if any(
            query_key in candidate_key or candidate_key in query_key
            for candidate_key in (_normalize_lookup(code), _normalize_lookup(name))
            if candidate_key
        )
    ]
    fuzzy_codes = {code for code, _ in fuzzy}
    if len(fuzzy_codes) == 1 and fuzzy:
        code, name = fuzzy[0]
        return _stock_resolved_query(query, code, name)
    if len(fuzzy_codes) > 1:
        raise AkshareResolutionError(
            "akshare_symbol_resolution_ambiguous",
            f"Multiple stock matches found for {query}.",
            {"query": query, "matches": [name for _, name in fuzzy[:10]]},
        )
    return None


def _resolve_stock_quote_query(query: str, ak_module: Any, resolver: AkshareResolver) -> AkshareResolvedQuery:
    resolved_from_table = _resolve_stock_from_code_name_table(query, ak_module)
    if resolved_from_table is not None:
        return resolved_from_table
    if re.fullmatch(r"\d{6}", query.strip()):
        return _stock_resolved_query(query, query.strip(), query.strip())
    return resolver.resolve("stock", query)


def _stock_individual_info_quote_frame(frame: pd.DataFrame, resolved: AkshareResolvedQuery) -> pd.DataFrame:
    if not {"item", "value"}.issubset(set(frame.columns)):
        return frame

    quote_row: dict[str, Any] = {}
    for _, row in frame.iterrows():
        item = str(row["item"]).strip() if pd.notna(row["item"]) else ""
        if item:
            quote_row[item] = row["value"]

    quote_row.setdefault("代码", quote_row.get("股票代码") or resolved.code)
    quote_row.setdefault("名称", quote_row.get("股票简称") or resolved.display_name)
    if "最新价" not in quote_row and "最新" in quote_row:
        quote_row["最新价"] = quote_row["最新"]
    return pd.DataFrame([quote_row])


def _stock_quote_frame(ak_module: Any, resolved: AkshareResolvedQuery) -> tuple[pd.DataFrame, str]:
    if hasattr(ak_module, "stock_individual_info_em"):
        try:
            frame = _stock_individual_info_quote_frame(ak_module.stock_individual_info_em(symbol=resolved.code), resolved)
            if isinstance(frame, pd.DataFrame) and not frame.empty:
                return frame, "ak.stock_individual_info_em"
        except Exception:
            # AkShare quote sources are independent; try the next source before failing.
            pass

    if hasattr(ak_module, "stock_zh_a_spot"):
        frame = _filter_frame(ak_module.stock_zh_a_spot(), resolved)
        if isinstance(frame, pd.DataFrame) and not frame.empty:
            return frame, "ak.stock_zh_a_spot"

    return _filter_frame(ak_module.stock_zh_a_spot_em(), resolved), "ak.stock_zh_a_spot_em"


def _stock_hist_period(period: str) -> str:
    return {"daily": "daily", "weekly": "weekly", "monthly": "monthly"}.get(period, "daily")


def _minute_period(period: str) -> str:
    return {"1m": "1", "5m": "5", "15m": "15", "30m": "30", "60m": "60"}.get(period, "1")


def _stock_adjust(adjust: str) -> str:
    return {"none": "", "qfq": "qfq", "hfq": "hfq"}.get(adjust, "")


def _board_period(period: str) -> str:
    return {"daily": "日k", "weekly": "周k", "monthly": "月k"}.get(period, "日k")


def _report_type_to_cn(report_type: str) -> str:
    return {
        "balance_sheet": "资产负债表",
        "income_statement": "利润表",
        "cash_flow": "现金流量表",
    }.get(report_type, "资产负债表")


def _filter_frame(frame: pd.DataFrame, resolved: AkshareResolvedQuery) -> pd.DataFrame:
    if frame.empty:
        return frame
    for code_column in ("代码", "symbol", "证券代码", "期权代码"):
        if code_column in frame.columns:
            code_values = frame[code_column].astype(str).str.strip()
            filtered = frame[code_values.map(lambda value: _matches_resolved_code(value, resolved))]
            if not filtered.empty:
                return filtered
    for name_column in ("名称", "name", "证券简称", "板块名称", "合约", "期权名称"):
        if name_column in frame.columns:
            filtered = frame[frame[name_column].astype(str).str.strip() == resolved.display_name]
            if not filtered.empty:
                return filtered
    return frame


def _matches_resolved_code(value: str, resolved: AkshareResolvedQuery) -> bool:
    value = value.strip()
    candidates = {resolved.code, resolved.akshare_symbol}
    if re.fullmatch(r"\d{6}", resolved.code):
        candidates.add(_prefixed_symbol(resolved.code))
    has_exchange_prefix = re.fullmatch(r"[a-z]{2}\d{6}", value.lower()) is not None
    return value in candidates or (has_exchange_prefix and value[-6:] == resolved.code)


def _time_range(req: AkshareToolRequest) -> dict[str, str] | None:
    payload = {}
    if req.startDate:
        payload["startDate"] = req.startDate
    if req.endDate:
        payload["endDate"] = req.endDate
    if req.period:
        payload["period"] = req.period
    return payload or None


def _stock_action(req: AkshareToolRequest, ak_module: Any, resolver: AkshareResolver) -> AkshareToolResponsePayload:
    if req.action == "quote":
        resolved = _resolve_stock_quote_query(_require_query(req), ak_module, resolver)
        frame, upstream = _stock_quote_frame(ak_module, resolved)
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream=upstream,
            frame=frame,
            limit=req.limit,
        )
    if req.action == "history":
        resolved = resolver.resolve("stock", _require_query(req))
        frame = ak_module.stock_zh_a_hist(
            symbol=resolved.code,
            period=_stock_hist_period(req.period),
            start_date=req.startDate or "19700101",
            end_date=req.endDate or "20500101",
            adjust=_stock_adjust(req.adjust),
        )
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.stock_zh_a_hist",
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    if req.action == "intraday":
        resolved = resolver.resolve("stock", _require_query(req))
        frame = ak_module.stock_zh_a_minute(symbol=_prefixed_symbol(resolved.code), period=_minute_period(req.period), adjust="")
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.stock_zh_a_minute",
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    if req.action == "order_book":
        resolved = resolver.resolve("stock", _require_query(req))
        frame = ak_module.stock_bid_ask_em(symbol=resolved.code)
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.stock_bid_ask_em",
            frame=frame,
            limit=req.limit,
        )
    if req.action == "fund_flow":
        resolved = resolver.resolve("stock", _require_query(req))
        market_code = resolved.metadata.get("exchange", _stock_exchange(resolved.code))
        frame = ak_module.stock_individual_fund_flow(stock=resolved.code, market=market_code)
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.stock_individual_fund_flow",
            frame=frame,
            limit=req.limit,
        )
    if req.action == "market_fund_flow":
        frame = ak_module.stock_market_fund_flow()
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query="A股市场",
            upstream="ak.stock_market_fund_flow",
            frame=frame,
            limit=req.limit,
        )
    if req.action == "financial_report":
        resolved = resolver.resolve("stock", _require_query(req))
        frame = ak_module.stock_financial_report_sina(stock=_prefixed_symbol(resolved.code), symbol=_report_type_to_cn(req.reportType))
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.stock_financial_report_sina",
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    if req.action == "financial_indicator":
        resolved = resolver.resolve("stock", _require_query(req))
        start_year = req.startDate[:4] if req.startDate else "1900"
        frame = ak_module.stock_financial_analysis_indicator(symbol=resolved.code, start_year=start_year)
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.stock_financial_analysis_indicator",
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    if req.action == "earnings_report":
        frame = ak_module.stock_yjbb_em(date=req.endDate or req.startDate or _quarter_end_yyyymmdd())
        resolved_query = "A股业绩报表"
        if req.query.strip():
            resolved = resolver.resolve("stock", req.query)
            frame = _filter_frame(frame, resolved)
            resolved_query = resolved.display_name
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved_query,
            upstream="ak.stock_yjbb_em",
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    if req.action == "earnings_forecast":
        frame = ak_module.stock_yjyg_em(date=req.endDate or req.startDate or _quarter_end_yyyymmdd())
        resolved_query = "A股业绩预告"
        if req.query.strip():
            resolved = resolver.resolve("stock", req.query)
            frame = _filter_frame(frame, resolved)
            resolved_query = resolved.display_name
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved_query,
            upstream="ak.stock_yjyg_em",
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    return err_response("akshare_market_action_not_supported", f"Unsupported stock action: {req.action}.")


def _board_action(req: AkshareToolRequest, ak_module: Any, resolver: AkshareResolver) -> AkshareToolResponsePayload:
    if req.market == "industry_board":
        if req.action == "list":
            frame = ak_module.stock_board_industry_name_em()
            return format_akshare_result(
                market=req.market,
                action=req.action,
                resolved_query="行业板块",
                upstream="ak.stock_board_industry_name_em",
                frame=frame,
                limit=req.limit,
            )
        if req.action == "history":
            resolved = resolver.resolve(req.market, _require_query(req))
            frame = ak_module.stock_board_industry_hist_em(
                symbol=resolved.akshare_symbol,
                start_date=req.startDate or "19700101",
                end_date=req.endDate or "20500101",
                period=_board_period(req.period),
                adjust="",
            )
            return format_akshare_result(
                market=req.market,
                action=req.action,
                resolved_query=resolved.display_name,
                upstream="ak.stock_board_industry_hist_em",
                frame=frame,
                limit=req.limit,
                time_range=_time_range(req),
            )
    if req.market == "concept_board":
        if req.action == "list":
            frame = ak_module.stock_board_concept_name_em()
            return format_akshare_result(
                market=req.market,
                action=req.action,
                resolved_query="概念板块",
                upstream="ak.stock_board_concept_name_em",
                frame=frame,
                limit=req.limit,
            )
        if req.action == "history":
            resolved = resolver.resolve(req.market, _require_query(req))
            frame = ak_module.stock_board_concept_hist_em(
                symbol=resolved.akshare_symbol,
                period=_stock_hist_period(req.period),
                start_date=req.startDate or "19700101",
                end_date=req.endDate or "20500101",
                adjust="",
            )
            return format_akshare_result(
                market=req.market,
                action=req.action,
                resolved_query=resolved.display_name,
                upstream="ak.stock_board_concept_hist_em",
                frame=frame,
                limit=req.limit,
                time_range=_time_range(req),
            )
    return err_response("akshare_market_action_not_supported", f"Unsupported board action: {req.market}/{req.action}.")


def _simple_quote_or_history(req: AkshareToolRequest, ak_module: Any, resolver: AkshareResolver) -> AkshareToolResponsePayload:
    if req.market == "etf":
        if req.action == "quote":
            resolved = resolver.resolve("etf", _require_query(req))
            frame = _filter_frame(ak_module.fund_etf_spot_em(), resolved)
            upstream = "ak.fund_etf_spot_em"
        elif req.action == "history":
            resolved = resolver.resolve("etf", _require_query(req))
            frame = ak_module.fund_etf_hist_em(
                symbol=resolved.code,
                period=_stock_hist_period(req.period),
                start_date=req.startDate or "19700101",
                end_date=req.endDate or "20500101",
                adjust=_stock_adjust(req.adjust),
            )
            upstream = "ak.fund_etf_hist_em"
        else:
            return err_response("akshare_market_action_not_supported", f"Unsupported etf action: {req.action}.")
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream=upstream,
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
        )
    if req.market == "convertible_bond":
        if req.action != "quote":
            return err_response("akshare_market_action_not_supported", f"Unsupported convertible bond action: {req.action}.")
        resolved = resolver.resolve("convertible_bond", _require_query(req))
        frame = _filter_frame(ak_module.bond_zh_hs_cov_spot(), resolved)
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.bond_zh_hs_cov_spot",
            frame=frame,
            limit=req.limit,
        )
    if req.market == "futures":
        if req.action == "main_contracts":
            frame = ak_module.futures_display_main_sina()
            return format_akshare_result(
                market=req.market,
                action=req.action,
                resolved_query="期货主力合约",
                upstream="ak.futures_display_main_sina",
                frame=frame,
                limit=req.limit,
            )
        if req.action == "history":
            resolved = resolver.resolve("futures", _require_query(req))
            frame = ak_module.futures_hist_em(
                symbol=resolved.akshare_symbol,
                period=_stock_hist_period(req.period),
                start_date=req.startDate or "19900101",
                end_date=req.endDate or "20500101",
            )
            return format_akshare_result(
                market=req.market,
                action=req.action,
                resolved_query=resolved.display_name,
                upstream="ak.futures_hist_em",
                frame=frame,
                limit=req.limit,
                time_range=_time_range(req),
            )
        return err_response("akshare_market_action_not_supported", f"Unsupported futures action: {req.action}.")
    if req.market == "option":
        resolved = resolver.resolve("option", _require_query(req))
        if req.action == "quote":
            frame = _filter_frame(ak_module.option_current_em(), resolved)
            upstream = "ak.option_current_em"
        elif req.action == "history":
            frame = ak_module.option_finance_minute_sina(symbol=resolved.code)
            upstream = "ak.option_finance_minute_sina"
        else:
            return err_response("akshare_market_action_not_supported", f"Unsupported option action: {req.action}.")
        notes = ["AkShare option history currently returns minute-level contract data."] if req.action == "history" else None
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream=upstream,
            frame=frame,
            limit=req.limit,
            time_range=_time_range(req),
            notes=notes,
        )
    if req.market == "forex":
        resolved = resolver.resolve("forex", _require_query(req))
        if req.action == "quote":
            start_date = req.endDate or _today_yyyymmdd()
            end_date = req.endDate or _today_yyyymmdd()
        elif req.action == "history":
            start_date = req.startDate or "19700101"
            end_date = req.endDate or _today_yyyymmdd()
        else:
            return err_response("akshare_market_action_not_supported", f"Unsupported forex action: {req.action}.")
        frame = ak_module.currency_boc_sina(symbol=resolved.akshare_symbol, start_date=start_date, end_date=end_date)
        return format_akshare_result(
            market=req.market,
            action=req.action,
            resolved_query=resolved.display_name,
            upstream="ak.currency_boc_sina",
            frame=frame,
            limit=req.limit,
            time_range={"startDate": start_date, "endDate": end_date, "period": req.period},
        )
    return err_response("akshare_market_action_not_supported", f"Unsupported market: {req.market}.")


def run_akshare_tool(
    req: AkshareToolRequest,
    *,
    ak_module: Any = ak,
    resolver: AkshareResolver | None = None,
) -> AkshareToolResponsePayload:
    resolver = resolver or AkshareResolver()
    try:
        if req.market == "stock":
            return _stock_action(req, ak_module, resolver)
        if req.market in {"industry_board", "concept_board"}:
            return _board_action(req, ak_module, resolver)
        return _simple_quote_or_history(req, ak_module, resolver)
    except AkshareResolutionError as error:
        return err_response(error.code, error.message, error.details)
    except ValueError as error:
        return err_response("akshare_invalid_arguments", str(error))
    except Exception as error:  # pragma: no cover - intentionally broad for upstream fragility
        return err_response("akshare_upstream_transport_error", str(error))
