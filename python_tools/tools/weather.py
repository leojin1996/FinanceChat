"""Weather fetch + normalization using Open-Meteo (no API key) and IP/geocoding helpers."""

from __future__ import annotations

import json
import math
import os
import ssl
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Callable, Literal

from python_tools.data.china_prefecture_cities import CHINA_PREFECTURE_CITIES, ChinaPrefectureCity, iter_city_aliases
from python_tools.models import (
    WeatherToolRequest,
    WeatherToolResponsePayload,
    WeatherToolResultPayload,
    clamp_days,
    err_response,
    ok_response,
)

# Budgets (seconds)
_DEFAULT_TIMEOUT = 12.0
_IP_TIMEOUT = 6.0
_GEO_TIMEOUT = 8.0
_WEATHER_TIMEOUT = 12.0
_AQI_TIMEOUT = 8.0

FetchJsonFn = Callable[[str, float], Any]


def _has_proxy_env() -> bool:
    keys = (
        "http_proxy",
        "https_proxy",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "all_proxy",
        "ALL_PROXY",
    )
    return any(bool(os.environ.get(k)) for k in keys)


def _is_proxy_connection_refused(exc: urllib.error.URLError) -> bool:
    reason = str(exc.reason).lower()
    # Common local proxy failures: [Errno 61] Connection refused / [WinError 10061]
    return "connection refused" in reason or "10061" in reason


def _is_ssl_cert_verify_error(exc: urllib.error.URLError) -> bool:
    return isinstance(exc.reason, ssl.SSLCertVerificationError)


def _load_json_with_opener(opener: Any, req: urllib.request.Request, timeout: float) -> Any:
    with opener.open(req, timeout=timeout) as resp:
        raw = resp.read()
    return json.loads(raw.decode("utf-8"))


def _fetch_json(url: str, timeout: float) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "FinanceChat-WeatherSidecar/0.1"})
    default_client = urllib.request.build_opener()
    try:
        return _load_json_with_opener(default_client, req, timeout)
    except urllib.error.URLError as exc:
        # Some environments export proxy vars (e.g. localhost:7890) while proxy is down.
        # In that case, retry once via direct connection so weather lookup still works.
        if _has_proxy_env() and _is_proxy_connection_refused(exc):
            direct_client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            return _load_json_with_opener(direct_client, req, timeout)
        # Some corporate/self-managed networks break cert chains for TLS interception.
        # Retry once with an unverified TLS context for public weather endpoints.
        if _is_ssl_cert_verify_error(exc):
            insecure_ssl = ssl._create_unverified_context()
            insecure_client = urllib.request.build_opener(urllib.request.HTTPSHandler(context=insecure_ssl))
            return _load_json_with_opener(insecure_client, req, timeout)
        raise


def fetch_json(url: str, timeout: float = _DEFAULT_TIMEOUT) -> Any:
    """HTTP GET JSON (used by tests via patch)."""
    return _fetch_json(url, timeout)


def map_upstream_error(exc: BaseException) -> WeatherToolResponsePayload:
    if isinstance(exc, urllib.error.HTTPError):
        return err_response(
            "weather_upstream_http",
            f"Weather upstream returned HTTP {exc.code}.",
        )
    if isinstance(exc, urllib.error.URLError):
        return err_response(
            "weather_upstream_network",
            f"Network error while fetching weather data: {exc.reason!s}.",
        )
    if isinstance(exc, TimeoutError):
        return err_response("weather_upstream_timeout", "A weather data request timed out.")
    if isinstance(exc, json.JSONDecodeError):
        return err_response("weather_upstream_invalid_json", "Upstream returned invalid JSON.")
    return err_response("weather_tool_internal_error", str(exc) or "Unexpected error.")


def aqi_category(aqi: float | None) -> str | None:
    if aqi is None or math.isnan(aqi):
        return None
    if aqi <= 50:
        return "good"
    if aqi <= 100:
        return "moderate"
    if aqi <= 150:
        return "unhealthy_sensitive"
    if aqi <= 200:
        return "unhealthy"
    if aqi <= 300:
        return "very_unhealthy"
    return "hazardous"


@dataclass
class ResolvedPlace:
    city: str
    region: str | None
    country: str
    latitude: float
    longitude: float
    timezone: str
    source: Literal["user-input", "ip-geolocation"]


def _contains_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


def normalize_city_lookup_key(value: str) -> str:
    clean = value.strip()
    if not clean:
        return ""
    if _contains_cjk(clean):
        return "".join(clean.split())

    normalized = unicodedata.normalize("NFKD", clean)
    chars: list[str] = []
    for ch in normalized:
        if unicodedata.category(ch) == "Mn":
            continue
        if ch.isalnum():
            chars.append(ch.lower())
    return "".join(chars)


def build_china_city_alias_index() -> dict[str, list[ChinaPrefectureCity]]:
    index: dict[str, list[ChinaPrefectureCity]] = defaultdict(list)
    for city in CHINA_PREFECTURE_CITIES:
        seen_keys: set[str] = set()
        for alias in iter_city_aliases(city):
            key = normalize_city_lookup_key(alias)
            if not key or key in seen_keys:
                continue
            seen_keys.add(key)
            index[key].append(city)
    return dict(index)


CHINA_CITY_ALIAS_INDEX = build_china_city_alias_index()


def find_china_city_record(name: str) -> ChinaPrefectureCity | None:
    key = normalize_city_lookup_key(name)
    if not key:
        return None
    matches = CHINA_CITY_ALIAS_INDEX.get(key)
    if not matches or len(matches) != 1:
        return None
    return matches[0]


def resolve_china_city(name: str) -> ResolvedPlace | None:
    city = find_china_city_record(name)
    if city is None:
        return None
    region = city["regionCn"]
    if region == city["officialCn"]:
        region = None
    return ResolvedPlace(
        city=city["english"],
        region=region,
        country="China",
        latitude=city["latitude"],
        longitude=city["longitude"],
        timezone=city["timezone"],
        source="user-input",
    )


def geocode_open_meteo(name: str, fetcher: FetchJsonFn) -> ResolvedPlace | None:
    clean = name.strip()
    if not clean:
        return None

    languages = ["zh", "en"] if _contains_cjk(clean) else ["en"]
    for language in languages:
        q = urllib.parse.quote_plus(clean)
        if not q:
            continue
        url = f"https://geocoding-api.open-meteo.com/v1/search?name={q}&count=1&language={language}&format=json"
        data = fetcher(url, _GEO_TIMEOUT)
        if not isinstance(data, dict):
            continue
        results = data.get("results")
        if not isinstance(results, list) or not results:
            continue
        first = results[0]
        if not isinstance(first, dict):
            continue
        try:
            lat = float(first["latitude"])
            lon = float(first["longitude"])
            tz = str(first.get("timezone") or "UTC")
            country = str(first.get("country") or "")
            resolved_name = str(first.get("name") or "")
            admin1 = first.get("admin1")
            region = str(admin1) if admin1 is not None else None
        except (KeyError, TypeError, ValueError):
            continue
        return ResolvedPlace(
            city=resolved_name or "Unknown",
            region=region,
            country=country or "Unknown",
            latitude=lat,
            longitude=lon,
            timezone=tz,
            source="user-input",
        )
    return None


def get_public_ip(fetcher: FetchJsonFn) -> str | None:
    try:
        data = fetcher("https://api.ipify.org?format=json", _IP_TIMEOUT)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    ip = data.get("ip")
    if not isinstance(ip, str) or not ip.strip():
        return None
    return ip.strip()


def _timezone_from_ipwho(data: dict[str, Any]) -> str:
    tz = data.get("timezone")
    if isinstance(tz, dict):
        tid = tz.get("id")
        if isinstance(tid, str) and tid:
            return tid
        utc = tz.get("utc")
        if isinstance(utc, str) and utc:
            return utc
        return "UTC"
    if isinstance(tz, str) and tz.strip():
        return tz.strip()
    return "UTC"


def geocode_ip(ip: str, fetcher: FetchJsonFn) -> ResolvedPlace | None:
    """IP geolocation via ipwho.is (free, no key)."""
    safe = urllib.parse.quote(ip, safe=".")
    url = f"https://ipwho.is/{safe}"
    try:
        data = fetcher(url, _GEO_TIMEOUT)
    except Exception:
        return None
    if not isinstance(data, dict) or not data.get("success"):
        return None
    try:
        lat = data.get("latitude")
        lon = data.get("longitude")
        if lat is None or lon is None:
            return None
        lat_f = float(lat)
        lon_f = float(lon)
        city = str(data.get("city") or "")
        region = str(data.get("region") or "") or None
        country = str(data.get("country") or "")
        tz = _timezone_from_ipwho(data)
    except (TypeError, ValueError):
        return None
    if not city:
        return None
    return ResolvedPlace(
        city=city,
        region=region,
        country=country or "Unknown",
        latitude=lat_f,
        longitude=lon_f,
        timezone=tz,
        source="ip-geolocation",
    )


def resolve_location(req: WeatherToolRequest, fetcher: FetchJsonFn) -> ResolvedPlace | None:
    """Prefer explicit place name; otherwise IP when allowed."""
    if req.locationQuery.strip():
        city = resolve_china_city(req.locationQuery)
        if city is not None:
            return city
        return geocode_open_meteo(req.locationQuery, fetcher)
    if req.useIpLocation:
        ip = get_public_ip(fetcher)
        if not ip:
            return None
        return geocode_ip(ip, fetcher)
    return None


def fetch_forecast_bundle(
    lat: float,
    lon: float,
    days: int,
    timezone: str,
    fetcher: FetchJsonFn,
) -> dict[str, Any]:
    tz_q = urllib.parse.quote(timezone, safe="")
    days = clamp_days(days)
    params = (
        f"latitude={lat}&longitude={lon}"
        f"&timezone={tz_q}"
        f"&forecast_days={days}"
        "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day"
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"
    )
    url = f"https://api.open-meteo.com/v1/forecast?{params}"
    data = fetcher(url, _WEATHER_TIMEOUT)
    if not isinstance(data, dict):
        raise ValueError("forecast response is not an object")
    return data


def fetch_air_quality(lat: float, lon: float, fetcher: FetchJsonFn) -> dict[str, Any] | None:
    params = f"latitude={lat}&longitude={lon}&current=us_aqi,pm10,pm2_5"
    url = f"https://air-quality-api.open-meteo.com/v1/air-quality?{params}"
    try:
        data = fetcher(url, _AQI_TIMEOUT)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    return data


def _wind_kph_from_ms(ms: float | None) -> float | None:
    if ms is None:
        return None
    try:
        return round(float(ms) * 3.6, 2)
    except (TypeError, ValueError):
        return None


def build_result_from_forecast(
    place: ResolvedPlace,
    forecast: dict[str, Any],
    air_quality: dict[str, Any] | None,
    days: int,
) -> WeatherToolResultPayload:
    current = forecast.get("current") if isinstance(forecast.get("current"), dict) else {}
    daily = forecast.get("daily") if isinstance(forecast.get("daily"), dict) else {}

    daily_time = daily.get("time")
    if not isinstance(daily_time, list):
        daily_time = []

    wcode_d = daily.get("weather_code")
    tmax = daily.get("temperature_2m_max")
    tmin = daily.get("temperature_2m_min")
    pmax = daily.get("precipitation_probability_max")

    forecast_days: list[dict[str, Any]] = []
    days = clamp_days(days)
    for i in range(min(days, len(daily_time))):
        date_s = str(daily_time[i])
        try:
            wc = int(wcode_d[i]) if isinstance(wcode_d, list) and i < len(wcode_d) else 0
        except (TypeError, ValueError):
            wc = 0
        try:
            tmax_c = float(tmax[i]) if isinstance(tmax, list) and i < len(tmax) else 0.0
        except (TypeError, ValueError):
            tmax_c = 0.0
        try:
            tmin_c = float(tmin[i]) if isinstance(tmin, list) and i < len(tmin) else 0.0
        except (TypeError, ValueError):
            tmin_c = 0.0
        prob: float | None = None
        if isinstance(pmax, list) and i < len(pmax) and pmax[i] is not None:
            try:
                prob = float(pmax[i])
            except (TypeError, ValueError):
                prob = None
        entry: dict[str, Any] = {
            "date": date_s,
            "weatherCode": wc,
            "tempMinC": round(tmin_c, 2),
            "tempMaxC": round(tmax_c, 2),
        }
        if prob is not None:
            entry["precipitationProbabilityMax"] = round(prob, 2)
        forecast_days.append(entry)

    try:
        temp_c = float(current.get("temperature_2m"))
    except (TypeError, ValueError):
        temp_c = 0.0
    apparent: float | None = None
    if current.get("apparent_temperature") is not None:
        try:
            apparent = float(current["apparent_temperature"])
        except (TypeError, ValueError):
            apparent = None
    try:
        wcode = int(current.get("weather_code", 0))
    except (TypeError, ValueError):
        wcode = 0
    wind_kph = _wind_kph_from_ms(current.get("wind_speed_10m"))
    is_day = bool(current.get("is_day", 1))

    cur_payload: dict[str, Any] = {
        "temperatureC": round(temp_c, 2),
        "weatherCode": wcode,
        "isDay": is_day,
    }
    if apparent is not None:
        cur_payload["apparentTemperatureC"] = round(apparent, 2)
    if wind_kph is not None:
        cur_payload["windSpeedKph"] = wind_kph

    resolved: dict[str, Any] = {
        "city": place.city,
        "country": place.country,
        "latitude": place.latitude,
        "longitude": place.longitude,
        "timezone": place.timezone,
        "source": place.source,
    }
    if place.region:
        resolved["region"] = place.region

    result: WeatherToolResultPayload = {
        "resolvedLocation": resolved,  # type: ignore[assignment]
        "current": cur_payload,  # type: ignore[assignment]
        "forecast": forecast_days,  # type: ignore[assignment]
    }

    if air_quality:
        aq_cur = air_quality.get("current") if isinstance(air_quality.get("current"), dict) else {}
        aqi_v = aq_cur.get("us_aqi")
        pm10 = aq_cur.get("pm10")
        pm25 = aq_cur.get("pm2_5")
        aq_payload: dict[str, Any] = {}
        if aqi_v is not None:
            try:
                aqi_f = float(aqi_v)
                aq_payload["aqi"] = round(aqi_f, 2)
                cat = aqi_category(aqi_f)
                if cat:
                    aq_payload["category"] = cat
            except (TypeError, ValueError):
                pass
        if pm25 is not None:
            try:
                aq_payload["pm2_5"] = round(float(pm25), 2)
            except (TypeError, ValueError):
                pass
        if pm10 is not None:
            try:
                aq_payload["pm10"] = round(float(pm10), 2)
            except (TypeError, ValueError):
                pass
        if aq_payload:
            result["airQuality"] = aq_payload  # type: ignore[assignment]

    return result


def run_weather_tool(
    req: WeatherToolRequest,
    fetcher: FetchJsonFn | None = None,
) -> WeatherToolResponsePayload:
    """Resolve location, fetch weather (+ optional AQI), return normalized payload."""
    fn: FetchJsonFn = fetcher or (lambda url, t: fetch_json(url, t))
    days = clamp_days(req.days)

    if not req.useIpLocation and not req.locationQuery.strip():
        return err_response(
            "weather_location_required",
            "Specify a city or enable IP-based location.",
        )

    try:
        place = resolve_location(req, fn)
    except Exception as exc:
        return map_upstream_error(exc)

    if place is None:
        if req.useIpLocation:
            return err_response(
                "weather_location_unresolved",
                "Could not determine your location from IP. Please name a city.",
            )
        return err_response(
            "weather_location_unresolved",
            f'Could not find a location matching "{req.locationQuery}".',
        )

    try:
        forecast = fetch_forecast_bundle(place.latitude, place.longitude, days, place.timezone, fn)
    except Exception as exc:
        return map_upstream_error(exc)

    air_quality: dict[str, Any] | None = None
    try:
        air_quality = fetch_air_quality(place.latitude, place.longitude, fn)
    except Exception:
        air_quality = None

    result = build_result_from_forecast(place, forecast, air_quality, days)
    return ok_response(result)
