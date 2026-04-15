"""Weather normalization and error mapping (no live network)."""

import io
import ssl
import unittest
import urllib.error
from unittest import mock

from python_tools.data.china_prefecture_cities import CHINA_PREFECTURE_CITIES, iter_city_aliases
from python_tools.models import WeatherToolRequest
from python_tools.tools.weather import (
    _fetch_json,
    build_result_from_forecast,
    find_china_city_record,
    map_upstream_error,
    normalize_city_lookup_key,
    run_weather_tool,
)


class TestMapUpstreamError(unittest.TestCase):
    def test_http_error(self) -> None:
        exc = urllib.error.HTTPError("https://example.com", 503, "unavailable", None, io.BytesIO(b""))
        out = map_upstream_error(exc)
        self.assertFalse(out["ok"])
        self.assertEqual(out["error"]["code"], "weather_upstream_http")

    def test_url_error(self) -> None:
        out = map_upstream_error(urllib.error.URLError("boom"))
        self.assertFalse(out["ok"])
        self.assertEqual(out["error"]["code"], "weather_upstream_network")

    def test_timeout(self) -> None:
        out = map_upstream_error(TimeoutError())
        self.assertFalse(out["ok"])
        self.assertEqual(out["error"]["code"], "weather_upstream_timeout")


class TestFetchJson(unittest.TestCase):
    def test_retries_without_proxy_when_proxy_refused(self) -> None:
        class DummyResponse:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def __enter__(self) -> "DummyResponse":
                return self

            def __exit__(self, exc_type, exc, tb) -> bool:
                return False

            def read(self) -> bytes:
                return self._body

        first_opener = mock.Mock()
        second_opener = mock.Mock()
        first_opener.open.side_effect = urllib.error.URLError("[Errno 61] Connection refused")
        second_opener.open.return_value = DummyResponse(b'{"ok": true}')

        with mock.patch.dict("os.environ", {"HTTPS_PROXY": "http://127.0.0.1:7890"}, clear=False):
            with mock.patch("urllib.request.build_opener", side_effect=[first_opener, second_opener]):
                data = _fetch_json("https://example.com", 1.0)

        self.assertEqual(data, {"ok": True})
        self.assertEqual(first_opener.open.call_count, 1)
        self.assertEqual(second_opener.open.call_count, 1)

    def test_retries_with_insecure_ssl_when_cert_chain_invalid(self) -> None:
        class DummyResponse:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def __enter__(self) -> "DummyResponse":
                return self

            def __exit__(self, exc_type, exc, tb) -> bool:
                return False

            def read(self) -> bytes:
                return self._body

        first_opener = mock.Mock()
        second_opener = mock.Mock()
        cert_err = ssl.SSLCertVerificationError(1, "certificate verify failed")
        first_opener.open.side_effect = urllib.error.URLError(cert_err)
        second_opener.open.return_value = DummyResponse(b'{"city":"beijing"}')

        with mock.patch("urllib.request.build_opener", side_effect=[first_opener, second_opener]):
            data = _fetch_json("https://example.com", 1.0)

        self.assertEqual(data, {"city": "beijing"})
        self.assertEqual(first_opener.open.call_count, 1)
        self.assertEqual(second_opener.open.call_count, 1)


class TestRunWeatherTool(unittest.TestCase):
    def test_location_required(self) -> None:
        req = WeatherToolRequest(
            locationQuery="",
            useIpLocation=False,
            days=2,
            includeLifestyleAdvice=True,
        )
        out = run_weather_tool(req, fetcher=lambda _u, _t: {})
        self.assertFalse(out["ok"])
        self.assertEqual(out["error"]["code"], "weather_location_required")

    def test_user_geocode_not_found(self) -> None:
        def fetcher(url: str, _timeout: float) -> object:
            if "geocoding-api.open-meteo.com" in url:
                return {"results": []}
            raise AssertionError(f"unexpected {url}")

        req = WeatherToolRequest(
            locationQuery="zzzz-not-a-real-city-12345",
            useIpLocation=False,
            days=2,
            includeLifestyleAdvice=True,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertFalse(out["ok"])
        self.assertEqual(out["error"]["code"], "weather_location_unresolved")

    def test_chinese_city_alias_resolves_beijing(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {
                        "temperature_2m": 21.0,
                        "weather_code": 1,
                        "wind_speed_10m": 3.0,
                        "is_day": 1,
                    },
                    "daily": {
                        "time": ["2026-04-15"],
                        "weather_code": [1],
                        "temperature_2m_max": [24.0],
                        "temperature_2m_min": [16.0],
                        "precipitation_probability_max": [10.0],
                    },
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 32.0}}
            raise AssertionError(f"unexpected {url}")

        req = WeatherToolRequest(
            locationQuery="北京",
            useIpLocation=False,
            days=1,
            includeLifestyleAdvice=False,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Beijing")
        self.assertFalse(any("geocoding-api.open-meteo.com" in url for url in calls))

    def test_chinese_city_with_suffix_resolves_beijing(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {
                        "temperature_2m": 18.0,
                        "weather_code": 2,
                        "wind_speed_10m": 4.0,
                        "is_day": 1,
                    },
                    "daily": {
                        "time": ["2026-04-15"],
                        "weather_code": [2],
                        "temperature_2m_max": [22.0],
                        "temperature_2m_min": [14.0],
                        "precipitation_probability_max": [15.0],
                    },
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 28.0}}
            raise AssertionError(f"unexpected {url}")

        req = WeatherToolRequest(
            locationQuery="北京市",
            useIpLocation=False,
            days=1,
            includeLifestyleAdvice=False,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Beijing")
        self.assertFalse(any("geocoding-api.open-meteo.com" in url for url in calls))

    def test_ambiguous_latin_alias_falls_back_to_generic_geocoder(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "geocoding-api.open-meteo.com" in url:
                if "name=fuzhou" in url.lower():
                    return {
                        "results": [
                            {
                                "name": "Fuzhou",
                                "latitude": 26.074478,
                                "longitude": 119.296482,
                                "country": "China",
                                "timezone": "Asia/Shanghai",
                                "admin1": "Fujian",
                            }
                        ]
                    }
                return {"results": []}
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {
                        "temperature_2m": 20.0,
                        "weather_code": 0,
                        "wind_speed_10m": 2.0,
                        "is_day": 1,
                    },
                    "daily": {
                        "time": ["2026-04-15"],
                        "weather_code": [0],
                        "temperature_2m_max": [23.0],
                        "temperature_2m_min": [15.0],
                        "precipitation_probability_max": [5.0],
                    },
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 20.0}}
            raise AssertionError(f"unexpected {url}")

        req = WeatherToolRequest(
            locationQuery="fuzhou",
            useIpLocation=False,
            days=1,
            includeLifestyleAdvice=False,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        geocode_calls = [url for url in calls if "geocoding-api.open-meteo.com" in url]
        self.assertEqual(len(geocode_calls), 1)
        self.assertIn("name=fuzhou", geocode_calls[0].lower())

    def test_prefecture_city_short_cn_resolves_via_dataset(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "geocoding-api.open-meteo.com" in url and "name=Hangzhou" in url:
                return {
                    "results": [
                        {
                            "name": "Hangzhou",
                            "latitude": 30.29365,
                            "longitude": 120.16142,
                            "country": "China",
                            "timezone": "Asia/Shanghai",
                            "admin1": "Zhejiang",
                        }
                    ]
                }
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {
                        "temperature_2m": 21.0,
                        "weather_code": 1,
                        "wind_speed_10m": 3.0,
                        "is_day": 1,
                    },
                    "daily": {
                        "time": ["2026-04-15"],
                        "weather_code": [1],
                        "temperature_2m_max": [25.0],
                        "temperature_2m_min": [18.0],
                        "precipitation_probability_max": [10.0],
                    },
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 35.0}}
            return {"results": []}

        req = WeatherToolRequest(
            locationQuery="杭州",
            useIpLocation=False,
            days=1,
            includeLifestyleAdvice=False,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Hangzhou")
        self.assertFalse(any("geocoding-api.open-meteo.com" in url for url in calls))

    def test_prefecture_city_pinyin_resolves_via_dataset(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "geocoding-api.open-meteo.com" in url and "name=Enshi" in url:
                return {
                    "results": [
                        {
                            "name": "Enshi",
                            "latitude": 30.3,
                            "longitude": 109.48333,
                            "country": "China",
                            "timezone": "Asia/Shanghai",
                            "admin1": "Hubei",
                        }
                    ]
                }
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {
                        "temperature_2m": 16.0,
                        "weather_code": 2,
                        "wind_speed_10m": 2.0,
                        "is_day": 1,
                    },
                    "daily": {
                        "time": ["2026-04-15"],
                        "weather_code": [2],
                        "temperature_2m_max": [19.0],
                        "temperature_2m_min": [11.0],
                        "precipitation_probability_max": [35.0],
                    },
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 22.0}}
            return {"results": []}

        req = WeatherToolRequest(
            locationQuery="enshi",
            useIpLocation=False,
            days=1,
            includeLifestyleAdvice=False,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Enshi")
        self.assertFalse(any("geocoding-api.open-meteo.com" in url for url in calls))

    def test_prefecture_region_and_league_resolve_via_local_coordinates(self) -> None:
        cases = [
            ("阿勒泰地区", "Altay"),
            ("锡林郭勒盟", "Xilin Gol"),
        ]

        for query, expected_city in cases:
            calls: list[str] = []

            def fetcher(url: str, _timeout: float) -> object:
                calls.append(url)
                if "api.open-meteo.com/v1/forecast" in url:
                    return {
                        "current": {
                            "temperature_2m": 10.0,
                            "weather_code": 0,
                            "wind_speed_10m": 1.0,
                            "is_day": 1,
                        },
                        "daily": {
                            "time": ["2026-04-15"],
                            "weather_code": [0],
                            "temperature_2m_max": [13.0],
                            "temperature_2m_min": [7.0],
                            "precipitation_probability_max": [5.0],
                        },
                    }
                if "air-quality-api.open-meteo.com" in url:
                    return {"current": {"us_aqi": 18.0}}
                return {"results": []}

            req = WeatherToolRequest(
                locationQuery=query,
                useIpLocation=False,
                days=1,
                includeLifestyleAdvice=False,
            )
            out = run_weather_tool(req, fetcher=fetcher)
            self.assertTrue(out["ok"])
            self.assertEqual(out["result"]["resolvedLocation"]["city"], expected_city)
            self.assertFalse(any("geocoding-api.open-meteo.com" in url for url in calls))

    def test_happy_path_mocked(self) -> None:
        def fetcher(url: str, _timeout: float) -> object:
            if "geocoding-api.open-meteo.com" in url:
                return {
                    "results": [
                        {
                            "name": "Testville",
                            "latitude": 10.0,
                            "longitude": 20.0,
                            "country": "TC",
                            "timezone": "UTC",
                            "admin1": "Region",
                        }
                    ]
                }
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {
                        "temperature_2m": 12.3,
                        "apparent_temperature": 11.0,
                        "weather_code": 2,
                        "wind_speed_10m": 5.0,
                        "is_day": 1,
                    },
                    "daily": {
                        "time": ["2026-04-14"],
                        "weather_code": [3],
                        "temperature_2m_max": [15.0],
                        "temperature_2m_min": [8.0],
                        "precipitation_probability_max": [40.0],
                    },
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 42.0, "pm10": 12.0, "pm2_5": 8.0}}
            return {}

        req = WeatherToolRequest(
            locationQuery="Testville",
            useIpLocation=False,
            days=1,
            includeLifestyleAdvice=True,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        res = out["result"]
        self.assertEqual(res["resolvedLocation"]["city"], "Testville")
        self.assertEqual(res["resolvedLocation"]["source"], "user-input")
        self.assertEqual(res["current"]["temperatureC"], 12.3)
        self.assertEqual(len(res["forecast"]), 1)
        self.assertIn("airQuality", res)

    def test_ip_path_missing_public_ip(self) -> None:
        def fetcher(url: str, _timeout: float) -> object:
            if "ipify.org" in url:
                return {}
            raise AssertionError("should not reach geocode")

        req = WeatherToolRequest(
            locationQuery="",
            useIpLocation=True,
            days=2,
            includeLifestyleAdvice=True,
        )
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertFalse(out["ok"])
        self.assertEqual(out["error"]["code"], "weather_location_unresolved")


class TestChinaPrefectureCityDataset(unittest.TestCase):
    def test_dataset_contains_expected_prefecture_level_representatives(self) -> None:
        names = {city["officialCn"] for city in CHINA_PREFECTURE_CITIES}
        self.assertEqual(len(CHINA_PREFECTURE_CITIES), 337)
        self.assertIn("北京市", names)
        self.assertIn("杭州市", names)
        self.assertIn("恩施土家族苗族自治州", names)
        self.assertIn("阿勒泰地区", names)
        self.assertIn("锡林郭勒盟", names)
        self.assertIn("重庆市", names)

    def test_dataset_required_fields_are_populated(self) -> None:
        for city in CHINA_PREFECTURE_CITIES:
            self.assertTrue(city["id"])
            self.assertTrue(city["officialCn"])
            self.assertTrue(city["shortCn"])
            self.assertTrue(city["pinyin"])
            self.assertTrue(city["pinyinCompact"])
            self.assertTrue(city["english"])
            self.assertTrue(city["timezone"])
            self.assertIsInstance(city["latitude"], float)
            self.assertIsInstance(city["longitude"], float)

    def test_duplicate_latin_aliases_are_treated_as_ambiguous(self) -> None:
        self.assertEqual(normalize_city_lookup_key("Fuzhou"), "fuzhou")
        self.assertIsNone(find_china_city_record("Fuzhou"))

    def test_city_alias_iteration_includes_expected_lookup_forms(self) -> None:
        beijing = next(city for city in CHINA_PREFECTURE_CITIES if city["officialCn"] == "北京市")
        aliases = set(iter_city_aliases(beijing))
        self.assertIn("北京市", aliases)
        self.assertIn("北京", aliases)
        self.assertIn("bei jing", aliases)
        self.assertIn("beijing", aliases)
        self.assertIn("Beijing", aliases)


class TestBuildResultFromForecast(unittest.TestCase):
    def test_partial_daily_arrays(self) -> None:
        from python_tools.tools.weather import ResolvedPlace

        place = ResolvedPlace(
            city="X",
            region=None,
            country="Y",
            latitude=1.0,
            longitude=2.0,
            timezone="UTC",
            source="user-input",
        )
        forecast = {
            "current": {"temperature_2m": 0.0, "weather_code": 0, "wind_speed_10m": None, "is_day": 1},
            "daily": {
                "time": ["2026-04-14", "2026-04-15"],
                "weather_code": [1],
                "temperature_2m_max": [10.0],
                "temperature_2m_min": [5.0, 4.0],
                "precipitation_probability_max": [None, 12.0],
            },
        }
        out = build_result_from_forecast(place, forecast, air_quality=None, days=2)
        self.assertEqual(len(out["forecast"]), 2)


if __name__ == "__main__":
    unittest.main()
