# Weather Chinese Location Normalization Design

## Overview

FinanceChat's weather tool currently fails for a common real-world query:

- user asks for `"北京"` weather
- the native tool loop correctly selects `weather.get_weather`
- the Python weather sidecar calls Open-Meteo geocoding with the raw Chinese query
- the upstream geocoder returns no `results`
- the assistant falls back to an error response

This is not a chat orchestration bug. It is a location normalization gap inside the Python weather sidecar.

## Requirement Understanding

The requested outcome is to fix the broken weather lookup flow so that common Chinese city names, starting with `"北京"`, resolve successfully through the existing weather tool path.

The fix must:

- preserve the current native tool-calling flow
- keep the existing weather sidecar as the execution backend
- address the root cause rather than masking the error in the UI
- add regression protection so the same failure mode does not come back

## Root Cause

The sidecar's `geocode_open_meteo()` function currently sends the user-provided `locationQuery` directly to Open-Meteo with a fixed query shape:

- `name=<raw user text>`
- `language=en`

For English queries such as `"Beijing"`, this returns valid results.

For Chinese queries such as `"北京"` or `"北京市"`, the same upstream endpoint returns no `results`, so `run_weather_tool()` emits:

- `weather_location_unresolved`

Because this failure happens in the sidecar, fixing `ChatService`, the tool registry, or the renderer would only hide the symptom.

## Goal

Make common Chinese place names resolve reliably in the Python weather sidecar before geocoding, without changing the tool contract.

## Non-Goals

This fix does not include:

- replacing Open-Meteo geocoding with a different provider
- building a comprehensive multilingual geocoder
- changing the native tool loop protocol
- changing the renderer trace UI
- bulk-cleaning old failed weather conversations or memory entries

## Proposed Approach

### Recommended option

Add a lightweight normalization layer inside `python_tools/tools/weather.py`.

Behavior:

1. accept the user-provided `locationQuery`
2. normalize obvious Chinese aliases into a geocoder-friendly query string
3. try geocoding with the normalized string first
4. fall back to the original query only if needed
5. keep returning the same `WeatherToolResponsePayload` shape

Initial scope should be intentionally small and explicit:

- support the real broken case: `"北京"` and `"北京市"`
- structure the alias map so more cities can be added later without rewriting the function

### Why this layer

This belongs in the Python sidecar because:

- the sidecar owns geocoding behavior
- every caller benefits automatically
- it keeps location resolution logic in one place
- it avoids leaking provider-specific workarounds into `ChatService`

## Design Details

### Normalization helper

Add a helper in `python_tools/tools/weather.py` that:

- trims the incoming query
- strips simple Chinese administrative suffixes when useful, such as `"市"`
- checks a small alias table for known mappings
- returns a normalized ASCII query when a mapping exists

Example initial mappings:

- `"北京"` -> `"Beijing"`
- `"北京市"` -> `"Beijing"`

The helper should be deterministic and side-effect free so it is easy to unit test.

### Geocoding flow update

Update `geocode_open_meteo()` so it does not rely on a single raw query.

Suggested flow:

1. build an ordered list of candidate query strings
2. candidates should include:
   - normalized alias, if present
   - original trimmed query, if different
3. call Open-Meteo for each candidate until one returns a valid result
4. return the first resolved place
5. if none resolve, return `None` as today

This keeps the change minimal while improving robustness for multilingual input.

### Contracts and compatibility

The following contracts should stay unchanged:

- `/tools/weather` HTTP API
- `WeatherToolRequest`
- `WeatherToolResponsePayload`
- TypeScript `WeatherToolsClient`
- native tool registry schema for `weather.get_weather`

This is a behavior fix, not a protocol change.

## Impacted Files

- Modify: `python_tools/tools/weather.py`
  - add query normalization and candidate geocoding flow
- Modify: `python_tools/tests/test_weather.py`
  - add regression tests for Chinese queries and candidate fallback behavior

## Testing Strategy

### Unit tests

Add focused Python tests for:

- `"北京"` resolving through alias normalization
- `"北京市"` resolving through alias normalization
- fallback order when normalized query fails but a later candidate succeeds
- unchanged unresolved behavior for truly unknown locations

These tests should use a fake fetcher so they validate the sidecar logic directly.

### Real-path verification

After implementation:

- run the Python weather tests
- run the relevant TypeScript chat/weather regression tests
- smoke the local sidecar over HTTP with a real `"北京"` request
- confirm the app no longer returns `weather_location_unresolved` for the Beijing weather query

## Risks And Edge Cases

- A tiny alias map will not solve every Chinese location immediately.
- Some Chinese names may be ambiguous even after normalization.
- Upstream geocoder behavior may still vary for less common locations.
- If the normalized candidate is wrong, it could resolve the wrong city, so the initial map should stay conservative and explicit.

## Acceptance Criteria

The fix is complete when all of the following are true:

- the Python sidecar resolves `"北京"` successfully through the existing weather tool path
- the `/tools/weather` API contract remains unchanged
- regression tests exist for the Chinese query path
- relevant automated tests pass
- a local sidecar smoke confirms the real request succeeds
