"""Request/response shapes aligned with TypeScript WeatherTool* contracts."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, TypedDict


class WeatherToolErrorPayload(TypedDict):
    code: str
    message: str


class WeatherResolvedLocationPayload(TypedDict, total=False):
    city: str
    region: str
    country: str
    latitude: float
    longitude: float
    timezone: str
    source: Literal["user-input", "ip-geolocation"]


class WeatherCurrentPayload(TypedDict, total=False):
    temperatureC: float
    apparentTemperatureC: float
    weatherCode: int
    windSpeedKph: float
    isDay: bool


class WeatherForecastDayPayload(TypedDict, total=False):
    date: str
    weatherCode: int
    tempMinC: float
    tempMaxC: float
    precipitationProbabilityMax: float


class WeatherAirQualityPayload(TypedDict, total=False):
    aqi: float
    pm2_5: float
    pm10: float
    category: str


class WeatherToolResultPayload(TypedDict, total=False):
    resolvedLocation: WeatherResolvedLocationPayload
    current: WeatherCurrentPayload
    forecast: list[WeatherForecastDayPayload]
    airQuality: WeatherAirQualityPayload


class WeatherToolOkResponse(TypedDict):
    ok: Literal[True]
    result: WeatherToolResultPayload


class WeatherToolErrResponse(TypedDict):
    ok: Literal[False]
    error: WeatherToolErrorPayload


WeatherToolResponsePayload = WeatherToolOkResponse | WeatherToolErrResponse


@dataclass
class WeatherToolRequest:
    locationQuery: str = ""
    useIpLocation: bool = False
    days: int = 3
    includeLifestyleAdvice: bool = True

    @staticmethod
    def from_json(data: Any) -> WeatherToolRequest | None:
        if not isinstance(data, dict):
            return None
        lq = data.get("locationQuery", "")
        uil = data.get("useIpLocation", False)
        days_raw = data.get("days", 3)
        advice = data.get("includeLifestyleAdvice", True)
        if not isinstance(lq, str):
            return None
        if not isinstance(uil, bool):
            return None
        if isinstance(days_raw, bool) or days_raw is None:
            return None
        if isinstance(days_raw, float):
            if not days_raw.is_integer():
                return None
            days = int(days_raw)
        elif isinstance(days_raw, int):
            days = days_raw
        else:
            return None
        if not isinstance(advice, bool):
            return None
        return WeatherToolRequest(
            locationQuery=lq.strip(),
            useIpLocation=uil,
            days=days,
            includeLifestyleAdvice=advice,
        )


def clamp_days(days: int) -> int:
    return max(1, min(5, days))


def err_response(code: str, message: str) -> WeatherToolErrResponse:
    return {"ok": False, "error": {"code": code, "message": message}}


def ok_response(result: WeatherToolResultPayload) -> WeatherToolOkResponse:
    return {"ok": True, "result": result}
