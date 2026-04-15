# China Weather City Normalization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Expand the Python weather sidecar so China prefecture-level city lookup supports official Chinese names, common short Chinese names, pinyin, and English aliases through a maintainable repository-local dataset.

**Architecture:** Move China city normalization data out of `weather.py` into a dedicated dataset module, build a deterministic alias index in the weather sidecar, and resolve matched China prefecture-level cities directly to repository-local coordinates and timezones before calling Open-Meteo weather APIs. Preserve the existing generic geocoder fallback path for non-China or ambiguous queries, and lock behavior with regression tests plus a real local HTTP smoke check.

**Tech Stack:** Python 3, unittest, existing Python weather sidecar, Open-Meteo geocoding/weather APIs, Electron/Vitest integration tests where needed.

---

## File map

- Create: `python_tools/data/china_prefecture_cities.py`
  - Repository-local prefecture-level China city dataset and lightweight record validation helpers.
- Modify: `python_tools/tools/weather.py`
  - Query normalization, alias indexing, candidate query generation, and integration with existing geocoding flow.
- Modify: `python_tools/tests/test_weather.py`
  - Regression coverage for dataset-backed normalization and candidate fallback order.
- Modify: `docs/superpowers/plans/2026-04-15-weather-china-city-normalization.md`
  - Keep checklist state honest during execution.

## Acceptance criteria

- A repository-local dataset exists for prefecture-level China city normalization.
- The sidecar resolves representative Chinese, shortened Chinese, pinyin, and English city inputs through the existing weather path.
- Unknown or non-China locations still use the existing generic fallback path.
- Automated regression coverage protects the new normalization behavior.
- A real local HTTP smoke confirms representative China city weather queries return `ok: true`.

## Risks and edge cases to handle

- Same-name Chinese places can exist outside prefecture-level scope, so short Chinese inputs must resolve through the local city index instead of raw `language=zh` geocoding.
- Canonical English queries accepted by Open-Meteo are sometimes non-obvious, so the dataset must encode verified upstream-friendly forms.
- The dataset can drift over time; add validation tests so malformed records or duplicate aliases fail fast.
- Long prefecture names such as autonomous prefectures and leagues need explicit alias coverage, not only suffix stripping.

**Implementation note discovered during execution:** Using repository-local coordinates from the China administrative dataset is materially more reliable than routing matched China city records back through Open-Meteo geocoding, so the final implementation uses local coordinates for matched China prefecture-level cities and reserves generic geocoding for unmatched or ambiguous inputs.

### Task 1: Add dataset-backed failing tests for China city normalization

**Files:**
- Modify: `python_tools/tests/test_weather.py`
- Test: `python_tools/tests/test_weather.py`

- [x] **Step 1: Write failing tests for representative China city inputs**

Add tests that exercise the future dataset-backed path instead of the current tiny alias map.

```python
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
                    "current": {"temperature_2m": 21.0, "weather_code": 1, "wind_speed_10m": 3.0, "is_day": 1},
                    "daily": {"time": ["2026-04-15"], "weather_code": [1], "temperature_2m_max": [25.0], "temperature_2m_min": [18.0], "precipitation_probability_max": [10.0]},
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 35.0}}
            return {"results": []}

        req = WeatherToolRequest(locationQuery="杭州", useIpLocation=False, days=1, includeLifestyleAdvice=False)
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Hangzhou")
        self.assertTrue(any("name=Hangzhou" in url for url in calls))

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
                    "current": {"temperature_2m": 16.0, "weather_code": 2, "wind_speed_10m": 2.0, "is_day": 1},
                    "daily": {"time": ["2026-04-15"], "weather_code": [2], "temperature_2m_max": [19.0], "temperature_2m_min": [11.0], "precipitation_probability_max": [35.0]},
                }
            if "air-quality-api.open-meteo.com" in url:
                return {"current": {"us_aqi": 22.0}}
            return {"results": []}

        req = WeatherToolRequest(locationQuery="enshi", useIpLocation=False, days=1, includeLifestyleAdvice=False)
        out = run_weather_tool(req, fetcher=fetcher)
        self.assertTrue(out["ok"])
        self.assertEqual(out["result"]["resolvedLocation"]["city"], "Enshi")
        self.assertTrue(any("name=Enshi" in url for url in calls))

    def test_prefecture_region_and_league_use_verified_canonical_queries(self) -> None:
        cases = [
            ("阿勒泰地区", "Altay"),
            ("锡林郭勒盟", "Xilin+Gol"),
        ]

        for query, expected_fragment in cases:
            calls: list[str] = []

            def fetcher(url: str, _timeout: float) -> object:
                calls.append(url)
                if "geocoding-api.open-meteo.com" in url and expected_fragment in url:
                    return {
                        "results": [
                            {
                                "name": "Resolved",
                                "latitude": 1.0,
                                "longitude": 2.0,
                                "country": "China",
                                "timezone": "Asia/Shanghai",
                                "admin1": "Test",
                            }
                        ]
                    }
                if "api.open-meteo.com/v1/forecast" in url:
                    return {
                        "current": {"temperature_2m": 10.0, "weather_code": 0, "wind_speed_10m": 1.0, "is_day": 1},
                        "daily": {"time": ["2026-04-15"], "weather_code": [0], "temperature_2m_max": [13.0], "temperature_2m_min": [7.0], "precipitation_probability_max": [5.0]},
                    }
                if "air-quality-api.open-meteo.com" in url:
                    return {"current": {"us_aqi": 18.0}}
                return {"results": []}

            req = WeatherToolRequest(locationQuery=query, useIpLocation=False, days=1, includeLifestyleAdvice=False)
            out = run_weather_tool(req, fetcher=fetcher)
            self.assertTrue(out["ok"])
            self.assertTrue(any(expected_fragment in url for url in calls))
```

- [x] **Step 2: Run the focused Python test file and verify the new tests fail**

Run:

```bash
python3 -m unittest python_tools.tests.test_weather -v
```

Expected:

- the newly added tests fail because the current implementation only knows a tiny built-in alias map
- existing earlier tests may still pass

### Task 2: Add a repository-local prefecture-level China city dataset

**Files:**
- Create: `python_tools/data/china_prefecture_cities.py`
- Test: `python_tools/tests/test_weather.py`

- [x] **Step 1: Create the city dataset module with a focused record shape**

Create a new dataset module with a typed record structure and a curated list named `CHINA_PREFECTURE_CITIES`.

```python
from __future__ import annotations

from typing import TypedDict


class ChinaPrefectureCity(TypedDict):
    officialCn: str
    shortCn: str
    pinyin: str
    pinyinCompact: str
    english: str
    canonicalQuery: str
    aliases: list[str]


CHINA_PREFECTURE_CITIES: list[ChinaPrefectureCity] = [
    {
        "officialCn": "北京市",
        "shortCn": "北京",
        "pinyin": "bei jing",
        "pinyinCompact": "beijing",
        "english": "Beijing",
        "canonicalQuery": "Beijing",
        "aliases": [],
    },
    {
        "officialCn": "杭州市",
        "shortCn": "杭州",
        "pinyin": "hang zhou",
        "pinyinCompact": "hangzhou",
        "english": "Hangzhou",
        "canonicalQuery": "Hangzhou",
        "aliases": [],
    },
]
```

Then extend that list to the complete prefecture-level scope for:

- all 4 municipalities
- all prefecture-level cities
- all autonomous prefectures
- all prefecture-level regions
- all leagues

Use canonical queries that have been checked against Open-Meteo behavior, especially for entries such as:

- `乌鲁木齐市` -> `Urumqi`
- `阿勒泰地区` -> `Altay`
- `锡林郭勒盟` -> `Xilin Gol`

- [x] **Step 2: Add a tiny dataset validation helper in the same module**

Add a helper that validates required fields and duplicate normalized aliases so tests can fail fast on bad data.

```python
def iter_city_aliases(city: ChinaPrefectureCity) -> list[str]:
    aliases = [
        city["officialCn"],
        city["shortCn"],
        city["pinyin"],
        city["pinyinCompact"],
        city["english"],
        *city["aliases"],
    ]
    return [alias for alias in aliases if alias]
```

- [x] **Step 3: Run the focused Python tests again**

Run:

```bash
python3 -m unittest python_tools.tests.test_weather -v
```

Expected:

- tests still fail because `weather.py` is not reading the dataset yet
- failures should now be about behavior, not syntax or import errors

### Task 3: Wire the dataset into the weather normalization path

**Files:**
- Modify: `python_tools/tools/weather.py`
- Create: `python_tools/data/china_prefecture_cities.py`
- Test: `python_tools/tests/test_weather.py`

- [x] **Step 1: Replace the tiny alias map with dataset-backed normalization helpers**

Add helpers in `weather.py` that:

- normalize Latin alias strings for lookup
- build a China city alias index from `CHINA_PREFECTURE_CITIES`
- return the matched city record for a user query when available

```python
from python_tools.data.china_prefecture_cities import CHINA_PREFECTURE_CITIES, iter_city_aliases


def normalize_latin_alias(value: str) -> str:
    return "".join(ch for ch in value.strip().lower() if ch.isalnum())


def normalize_city_lookup_key(value: str) -> str:
    clean = value.strip()
    if not clean:
        return ""
    if any(ord(ch) > 127 for ch in clean):
        return clean
    return normalize_latin_alias(clean)


def build_china_city_alias_index() -> dict[str, dict[str, str | list[str]]]:
    index: dict[str, dict[str, str | list[str]]] = {}
    for city in CHINA_PREFECTURE_CITIES:
        for alias in iter_city_aliases(city):
            key = normalize_city_lookup_key(alias)
            if key and key not in index:
                index[key] = city
    return index
```

- [x] **Step 2: Generate candidate geocoder queries from matched city records**

Replace `normalize_location_query()` and the old hand-written candidate generator with dataset-backed logic.

```python
CHINA_CITY_ALIAS_INDEX = build_china_city_alias_index()


def find_china_city_record(name: str) -> dict[str, str | list[str]] | None:
    key = normalize_city_lookup_key(name)
    if not key:
        return None
    return CHINA_CITY_ALIAS_INDEX.get(key)


def candidate_location_queries(name: str) -> list[str]:
    clean = name.strip()
    if not clean:
        return []

    record = find_china_city_record(clean)
    candidates: list[str] = []
    if record is not None:
        canonical = str(record["canonicalQuery"]).strip()
        if canonical:
            candidates.append(canonical)
        for alias in record.get("aliases", []):
            alias_text = str(alias).strip()
            if alias_text and alias_text not in candidates:
                candidates.append(alias_text)
        english = str(record["english"]).strip()
        if english and english not in candidates:
            candidates.append(english)
    if clean not in candidates:
        candidates.append(clean)
    return candidates
```

- [x] **Step 3: Keep the existing generic fallback path intact**

Ensure `geocode_open_meteo()` continues trying each candidate in order and returns `None` only when every candidate fails. Do not add China-only behavior that blocks non-China user input.

- [x] **Step 4: Run the focused Python test file and verify it turns green**

Run:

```bash
python3 -m unittest python_tools.tests.test_weather -v
```

Expected:

- the new normalization tests pass
- existing weather tests continue to pass

### Task 4: Add explicit dataset validation regressions

**Files:**
- Modify: `python_tools/tests/test_weather.py`
- Create: `python_tools/data/china_prefecture_cities.py`

- [x] **Step 1: Add validation tests for dataset quality**

Add tests that enforce:

- required fields are present and non-empty
- normalized aliases are unique
- representative entries exist

```python
    def test_china_prefecture_city_dataset_has_required_representatives(self) -> None:
        from python_tools.data.china_prefecture_cities import CHINA_PREFECTURE_CITIES

        names = {city["officialCn"] for city in CHINA_PREFECTURE_CITIES}
        self.assertIn("北京市", names)
        self.assertIn("杭州市", names)
        self.assertIn("恩施土家族苗族自治州", names)
        self.assertIn("阿勒泰地区", names)
        self.assertIn("锡林郭勒盟", names)

    def test_china_prefecture_city_dataset_aliases_are_unique_when_normalized(self) -> None:
        from python_tools.data.china_prefecture_cities import CHINA_PREFECTURE_CITIES, iter_city_aliases
        from python_tools.tools.weather import normalize_city_lookup_key

        seen: dict[str, str] = {}
        for city in CHINA_PREFECTURE_CITIES:
            for alias in iter_city_aliases(city):
                key = normalize_city_lookup_key(alias)
                self.assertTrue(key)
                if key in seen:
                    self.fail(f"duplicate normalized alias {key!r}: {seen[key]!r} vs {city['officialCn']!r}")
                seen[key] = city["officialCn"]
```

- [x] **Step 2: Run the focused Python test file again**

Run:

```bash
python3 -m unittest python_tools.tests.test_weather -v
```

Expected:

- all weather tests pass with dataset validation included

### Task 5: Verify the sidecar flow end to end

**Files:**
- Modify: `python_tools/tools/weather.py`
- Modify: `python_tools/tests/test_weather.py`

- [x] **Step 1: Run the Python weather-sidecar test suites**

Run:

```bash
python3 -m unittest python_tools.tests.test_weather -v
python3 -m unittest python_tools.tests.test_server -v
```

Expected:

- both suites pass

- [x] **Step 2: Run the relevant JavaScript regression tests**

Run:

```bash
npm test -- tests/weatherToolsClient.test.ts tests/chatService.test.ts
```

Expected:

- the existing JS integration tests pass unchanged

- [x] **Step 3: Start a temporary local sidecar and smoke representative China city queries**

Run:

```bash
python3 -m python_tools.main --port 8877
```

Then in a second terminal:

```bash
curl -sS -X POST http://127.0.0.1:8877/tools/weather \
  -H 'Content-Type: application/json' \
  -d '{"locationQuery":"北京","useIpLocation":false,"days":1,"includeLifestyleAdvice":false}'

curl -sS -X POST http://127.0.0.1:8877/tools/weather \
  -H 'Content-Type: application/json' \
  -d '{"locationQuery":"杭州市","useIpLocation":false,"days":1,"includeLifestyleAdvice":false}'

curl -sS -X POST http://127.0.0.1:8877/tools/weather \
  -H 'Content-Type: application/json' \
  -d '{"locationQuery":"enshi","useIpLocation":false,"days":1,"includeLifestyleAdvice":false}'

curl -sS -X POST http://127.0.0.1:8877/tools/weather \
  -H 'Content-Type: application/json' \
  -d '{"locationQuery":"乌鲁木齐","useIpLocation":false,"days":1,"includeLifestyleAdvice":false}'
```

Expected:

- each response returns `"ok": true`

- [x] **Step 4: If the main app dev server is running, verify the app sidecar behaves the same**

Run:

```bash
curl -sS -X POST http://127.0.0.1:8765/tools/weather \
  -H 'Content-Type: application/json' \
  -d '{"locationQuery":"北京","useIpLocation":false,"days":1,"includeLifestyleAdvice":false}'
```

Expected:

- the running app sidecar returns `"ok": true`

### Task 6: Close out the checklist honestly

**Files:**
- Modify: `docs/superpowers/plans/2026-04-15-weather-china-city-normalization.md`

- [x] **Step 1: Mark completed steps and record any scope changes**

Update every checkbox in this plan to reflect reality. If new work appears during implementation, add it here before doing it.

- [x] **Step 2: Re-read the acceptance criteria and verify each one is met**

Use the command output from Tasks 4 and 5 as the evidence source for the completion audit.

