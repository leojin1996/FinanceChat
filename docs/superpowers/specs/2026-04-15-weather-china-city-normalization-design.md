# China Weather City Normalization Design

## Requirement understanding

The user wants the weather sidecar to recognize Chinese city names across mainland China rather than only a tiny hand-written alias list.

For this change, "all cities" is scoped to:

- all prefecture-level cities
- all autonomous prefectures
- all prefecture-level regions
- all leagues
- the 4 municipalities

The lookup should support:

- official Chinese city names
- common shortened Chinese forms
- pinyin input
- common English city names

The goal is not to build a full administrative-division search engine. The goal is to make weather lookup reliably resolve the intended Chinese prefecture-level city into a geocoder query that Open-Meteo can resolve correctly.

## Current problem

The current implementation only supports a tiny hard-coded alias map inside `python_tools/tools/weather.py`.

That works for `北京`, but it does not scale to nationwide coverage. It also leaves two real failure classes:

1. Open-Meteo geocoding with `language=en` often fails on raw Chinese names.
2. Open-Meteo geocoding with `language=zh` can return the wrong same-name place for short Chinese inputs such as `北京` or `杭州`.

The sidecar therefore needs an internal normalization layer that can recognize Chinese prefecture-level cities before calling the upstream geocoder.

## Success criteria

This design is successful if:

- the sidecar can resolve the intended weather location for prefecture-level Chinese city queries across China
- the sidecar accepts official Chinese names, common short Chinese names, pinyin, and English aliases
- the implementation remains maintainable and auditable instead of expanding a large in-code alias dictionary
- existing free-form non-China location lookups continue to work
- regressions are covered by automated tests and a real HTTP smoke check

## Assumptions

- A repository-local static dataset is acceptable for this feature.
- Prefecture-level administrative coverage is sufficient for this scope; county-level cities and districts are out of scope.
- We can use a curated canonical geocoder query per city when the raw Chinese name is ambiguous or unsupported upstream.
- The initial dataset can be maintained in the repository and updated later if administrative names change.

## Out of scope

The following are explicitly out of scope for this change:

- county-level cities, districts, counties, banners, and sub-prefecture matching
- province-only lookups such as `浙江天气`
- fuzzy natural-language extraction beyond the existing application path
- adding a second live administrative-division upstream dependency
- full transliteration generation via a new external Python dependency

## Options considered

### Option 1: Keep growing the in-code alias map

Add all Chinese aliases directly to `python_tools/tools/weather.py`.

Pros:

- fast to start
- no extra files

Cons:

- quickly becomes unmaintainable
- hard to review and test
- mixes data maintenance with geocoding logic
- awkward for pinyin and English variants

Decision: reject.

### Option 2: Add a static China prefecture-city dataset plus a light matcher

Store normalized city records in a dedicated data file and let the weather module build a lookup index from it.

Pros:

- clear separation between data and logic
- easier to review and extend
- supports multiple aliases per city cleanly
- makes nationwide coverage realistic

Cons:

- introduces a data file that must be kept in sync with reality
- requires validation tests for dataset quality

Decision: accept.

### Option 3: Resolve administrative divisions from a live upstream before weather lookup

Query a separate online administrative-division API at runtime, then translate into weather geocoder queries.

Pros:

- potentially more up to date

Cons:

- adds another network dependency to every weather lookup
- creates a more fragile chain
- increases failure modes and complexity

Decision: reject.

## Recommended design

### 1. Static city dataset

Add a repository-local static data file dedicated to Chinese prefecture-level weather lookup normalization.

Each record should contain at least:

- `officialCn`: official Chinese name
- `shortCn`: common shortened Chinese name
- `pinyin`: spaced pinyin form
- `pinyinCompact`: compact pinyin form
- `english`: common English city name
- `canonicalQuery`: the preferred geocoder query sent to Open-Meteo
- `aliases`: optional extra aliases for special cases

The dataset should cover:

- prefecture-level cities
- autonomous prefectures
- prefecture-level regions
- leagues
- the 4 municipalities

The data file should be reviewed as product data, not hidden inside control flow.

**Execution note:** During implementation, repository-local prefecture-level center coordinates proved more reliable than translating every matched China city back into an upstream geocoder query. The final implementation therefore uses the static dataset for both lookup and China-city coordinates, while preserving generic geocoder fallback for unmatched or ambiguous inputs.

### 2. Matching and normalization

The weather sidecar should normalize user-provided location text before geocoding.

Normalization should include:

- trimming whitespace
- ASCII lowercasing for Latin input
- collapsing common separators such as spaces, hyphens, and apostrophes for Latin matching
- preserving the original query for fallback behavior

The matcher should build an alias index where multiple normalized tokens can map to one city record:

- official Chinese name
- shortened Chinese name
- pinyin
- compact pinyin
- English name
- explicit aliases

If a normalized query matches a city record, the sidecar should prefer that record's `canonicalQuery`.

### 3. Candidate query strategy

For a matched Chinese city record, geocoding should try candidates in this order:

1. `canonicalQuery`
2. additional aliases from the record that are likely to resolve upstream
3. the original raw query

For inputs that do not match the China city index, the sidecar should preserve the existing generic behavior and geocode the raw query directly.

This keeps worldwide free-form lookup working while making Chinese city resolution deterministic and safer.

### 4. File structure

I recommend this file split:

- `python_tools/data/china_prefecture_cities.py`
  - static city records
- `python_tools/tools/weather.py`
  - normalization helpers, index construction, candidate query generation, and existing weather lookup flow
- `python_tools/tests/test_weather.py`
  - regression coverage for normalization, fallback order, and representative real-world city aliases

This keeps the weather module focused on behavior while moving bulk data out of the main logic file.

### 5. Error handling and safety

If a city record exists but its `canonicalQuery` fails upstream:

- the sidecar should try the record's other candidates before giving up
- if all city-specific candidates fail, it should still try the original raw query
- if all candidates fail, it should return the existing `weather_location_unresolved` error

The implementation should not silently guess a different Chinese city when there is no deterministic match in the local index.

### 6. Testing strategy

Testing should cover three levels:

1. Dataset-backed normalization tests
   - verify representative official Chinese names resolve
   - verify common short Chinese names resolve
   - verify pinyin and English aliases resolve

2. Candidate-order and fallback tests
   - verify `canonicalQuery` is tried first
   - verify fallback to alternate aliases works
   - verify fallback to the raw query still works

3. Realistic smoke verification
   - run the Python weather sidecar locally
   - send real HTTP weather requests for a small representative set such as `北京`, `杭州市`, `enshi`, and `乌鲁木齐`
   - confirm the response is `ok: true`

Representative automated regression coverage should include at least:

- a municipality: `北京`
- a standard prefecture-level city: `杭州`
- an autonomous prefecture: `恩施土家族苗族自治州` and `enshi`
- a prefecture-level region: `阿勒泰地区`
- a league: `锡林郭勒盟`
- a municipality or Xinjiang city with non-trivial English form: `乌鲁木齐` and `urumqi`

## Risks and edge cases

- Some English forms accepted by Open-Meteo are non-obvious, such as `Urumqi` versus `Ürümqi`, so canonical queries must be verified rather than inferred blindly.
- Some short Chinese names are ambiguous outside the prefecture-level scope, so the local index must stay deterministic.
- A hand-maintained dataset can drift over time; tests should make it obvious when a record is malformed, missing required fields, or produces duplicate normalized aliases.
- Autonomous prefectures and leagues may need a more explicit alias list than standard cities.

## Acceptance criteria

Before this work can be called done:

- a repository-local prefecture-level China city dataset exists
- the weather sidecar uses that dataset for Chinese city normalization
- representative automated tests cover Chinese, shortened Chinese, pinyin, and English aliases
- existing unresolved-location behavior is preserved for unknown inputs
- a real local HTTP smoke confirms representative Chinese city requests return `ok: true`
