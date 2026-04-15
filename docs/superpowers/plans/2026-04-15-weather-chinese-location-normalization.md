# Weather Chinese Location Normalization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the Python weather sidecar so common Chinese place names such as `北京` resolve through the existing `weather.get_weather` flow instead of returning `weather_location_unresolved`.

**Architecture:** Keep the existing TypeScript chat and tool contracts unchanged. Add a small, deterministic query-normalization layer in `python_tools/tools/weather.py`, then make Open-Meteo geocoding try a normalized candidate before falling back to the original query. Cover the behavior with Python regression tests and verify with both local function tests and an HTTP sidecar smoke.

**Tech Stack:** Python 3, unittest, Open-Meteo geocoding, local weather HTTP sidecar, existing Electron/TypeScript chat stack

---

## File Structure

- Modify: `python_tools/tools/weather.py`
  Purpose: add Chinese location normalization helpers and candidate geocoding order without changing the external tool contract.
- Modify: `python_tools/tests/test_weather.py`
  Purpose: add regression coverage for Chinese aliases and candidate fallback behavior.
- Modify: `docs/superpowers/plans/2026-04-15-weather-chinese-location-normalization.md`
  Purpose: keep the implementation checklist updated during execution.

## Acceptance Criteria Mapping

- `run_weather_tool()` resolves `北京` through the existing weather path.
- The `/tools/weather` HTTP contract remains unchanged.
- Python regression tests cover the Chinese query path.
- Existing TypeScript weather/chat regression tests still pass.
- A local HTTP smoke confirms a real `北京` request no longer returns `weather_location_unresolved`.

## Task 1: Regression Tests For Chinese Queries

**Files:**
- Modify: `python_tools/tests/test_weather.py`

- [x] **Step 1: Add a failing test for `北京` alias normalization**

```python
    def test_chinese_city_alias_resolves_beijing(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "geocoding-api.open-meteo.com" in url:
                if "name=Beijing" in url:
                    return {
                        "results": [
                            {
                                "name": "Beijing",
                                "latitude": 39.9075,
                                "longitude": 116.39723,
                                "country": "China",
                                "timezone": "Asia/Shanghai",
                                "admin1": "Beijing",
                            }
                        ]
                    }
                return {"generationtime_ms": 0.1}
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {"temperature_2m": 21.0, "weather_code": 1, "wind_speed_10m": 3.0, "is_day": 1},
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

        req = WeatherToolRequest(locationQuery="北京", useIpLocation=False, days=1, includeLifestyleAdvice=False)
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Beijing")
        self.assertTrue(any("name=Beijing" in url for url in calls))
```

- [x] **Step 2: Add a failing test for fallback order when the normalized candidate misses**

```python
    def test_geocode_falls_back_to_original_query_after_normalized_miss(self) -> None:
        calls: list[str] = []

        def fetcher(url: str, _timeout: float) -> object:
            calls.append(url)
            if "geocoding-api.open-meteo.com" in url:
                if "name=Beijing" in url:
                    return {"results": []}
                if "name=%E5%8C%97%E4%BA%AC" in url:
                    return {
                        "results": [
                            {
                                "name": "北京",
                                "latitude": 39.9075,
                                "longitude": 116.39723,
                                "country": "中国",
                                "timezone": "Asia/Shanghai",
                                "admin1": "北京市",
                            }
                        ]
                    }
            if "api.open-meteo.com/v1/forecast" in url:
                return {
                    "current": {"temperature_2m": 20.0, "weather_code": 0, "wind_speed_10m": 2.0, "is_day": 1},
                    "daily": {
                        "time": ["2026-04-15"],
                        "weather_code": [0],
                        "temperature_2m_max": [23.0],
                        "temperature_2m_min": [15.0],
                        "precipitation_probability_max": [5.0],
                    },
                }
            return {"current": {"us_aqi": 20.0}}

        req = WeatherToolRequest(locationQuery="北京", useIpLocation=False, days=1, includeLifestyleAdvice=False)
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertGreaterEqual(len([url for url in calls if "geocoding-api.open-meteo.com" in url]), 2)
```

- [x] **Step 3: Run the Python weather tests to verify they fail for the right reason**

Run: `python3 -m unittest python_tools.tests.test_weather -v`
Expected: FAIL because the current geocoder does not normalize `北京` into a resolvable candidate query.

## Task 2: Minimal Sidecar Normalization Implementation

**Files:**
- Modify: `python_tools/tools/weather.py`

- [x] **Step 1: Add deterministic normalization helpers**

```python
_CHINESE_LOCATION_ALIASES: dict[str, str] = {
    "北京": "Beijing",
    "北京市": "Beijing",
}


def normalize_location_query(name: str) -> str | None:
    clean = name.strip()
    if not clean:
        return None
    if clean in _CHINESE_LOCATION_ALIASES:
        return _CHINESE_LOCATION_ALIASES[clean]
    simplified = clean.removesuffix("市")
    if simplified in _CHINESE_LOCATION_ALIASES:
        return _CHINESE_LOCATION_ALIASES[simplified]
    return None


def candidate_location_queries(name: str) -> list[str]:
    clean = name.strip()
    if not clean:
        return []
    candidates: list[str] = []
    normalized = normalize_location_query(clean)
    if normalized:
        candidates.append(normalized)
    if clean not in candidates:
        candidates.append(clean)
    return candidates
```

- [x] **Step 2: Update `geocode_open_meteo()` to try ordered candidates**

```python
def geocode_open_meteo(name: str, fetcher: FetchJsonFn) -> ResolvedPlace | None:
    for candidate in candidate_location_queries(name):
        q = urllib.parse.quote_plus(candidate)
        if not q:
            continue
        url = f"https://geocoding-api.open-meteo.com/v1/search?name={q}&count=1&language=en&format=json"
        data = fetcher(url, _GEO_TIMEOUT)
        if not isinstance(data, dict):
            continue
        results = data.get("results")
        if not isinstance(results, list) or not results:
            continue
        first = results[0]
        if not isinstance(first, dict):
            continue
        ...
        return ResolvedPlace(...)
    return None
```

- [x] **Step 3: Keep the failure shape unchanged**

```python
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
```

This step is complete when the implementation still returns the same unresolved error contract for truly unknown locations.

- [x] **Step 4: Re-run the Python weather tests to verify they pass**

Run: `python3 -m unittest python_tools.tests.test_weather -v`
Expected: PASS with the new `北京` regression coverage included.

## Task 3: Integration Verification And Completion Audit

**Files:**
- Modify: `docs/superpowers/plans/2026-04-15-weather-chinese-location-normalization.md`

- [x] **Step 1: Run relevant TypeScript regression tests**

Run: `npm test -- tests/weatherToolsClient.test.ts tests/chatService.test.ts`
Expected: PASS, confirming the unchanged tool contract still works through the existing TypeScript path.

- [x] **Step 2: Run a local HTTP sidecar smoke with a real `北京` request**

Run in one terminal:
```bash
python3 -m python_tools.main --port 8877
```

Run in another terminal:
```bash
curl -sS -X POST http://127.0.0.1:8877/tools/weather \
  -H 'content-type: application/json' \
  -d '{"locationQuery":"北京","useIpLocation":false,"days":1,"includeLifestyleAdvice":false}'
```

Expected: JSON with `"ok": true` and a resolved Beijing location, not `weather_location_unresolved`.

- [x] **Step 3: Update this plan with checked boxes**

```md
- [x] Step completed with verification
```

- [x] **Step 4: Summarize the completion audit**

```md
Initial checklist, final checklist status, files changed, tests updated, exact verification commands run, remaining risks, and acceptance-criteria review.
```
