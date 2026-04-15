"""Normalize AkShare DataFrame outputs into compact JSON payloads."""

from __future__ import annotations

from typing import Any

import pandas as pd

from python_tools.models import AkshareToolResponsePayload, akshare_ok_response, err_response


def _json_safe_scalar(value: Any) -> str | int | float | bool | None:
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except TypeError:
        pass
    if isinstance(value, (str, int, float, bool)):
        return value
    if hasattr(value, "item"):
        try:
            item = value.item()
        except Exception:
            item = None
        if isinstance(item, (str, int, float, bool)) or item is None:
            return item
    return str(value)


def _build_summary(
    market: str,
    action: str,
    resolved_query: str,
    frame: pd.DataFrame,
    sampled: bool,
) -> str:
    first = frame.iloc[0].to_dict() if not frame.empty else {}
    label = resolved_query or str(first.get("名称") or first.get("name") or first.get("代码") or market)
    for candidate in ("最新价", "收盘", "close", "最新", "trade"):
        if candidate in first and _json_safe_scalar(first[candidate]) is not None:
            return f"{label} {candidate}={_json_safe_scalar(first[candidate])}，{action} 返回 {len(frame)} 条记录。"
    suffix = "，已截样展示。" if sampled else "。"
    return f"{label} 的 {market}/{action} 返回 {len(frame)} 条记录{suffix}"


def format_akshare_result(
    *,
    market: str,
    action: str,
    resolved_query: str,
    upstream: str,
    frame: Any,
    limit: int,
    time_range: dict[str, str] | None = None,
    notes: list[str] | None = None,
) -> AkshareToolResponsePayload:
    if not isinstance(frame, pd.DataFrame):
        return err_response(
            "akshare_upstream_invalid_response",
            "AkShare did not return a DataFrame.",
        )
    if frame.empty:
        return err_response(
            "akshare_upstream_empty_result",
            "AkShare returned no rows for this query.",
        )

    columns = [str(column) for column in frame.columns]
    sampled_frame = frame.head(limit).copy()
    rows: list[dict[str, Any]] = []
    for _, row in sampled_frame.iterrows():
        rows.append({str(column): _json_safe_scalar(value) for column, value in row.items()})

    sampled = len(frame.index) > len(rows)
    payload = {
        "summary": _build_summary(market, action, resolved_query, frame, sampled),
        "market": market,
        "action": action,
        "resolvedQuery": resolved_query,
        "upstream": upstream,
        "columns": columns,
        "rows": rows,
        "rowCount": int(len(frame.index)),
        "sampled": sampled,
    }
    if time_range:
        payload["timeRange"] = time_range
    if notes:
        payload["notes"] = notes
    return akshare_ok_response(payload)
