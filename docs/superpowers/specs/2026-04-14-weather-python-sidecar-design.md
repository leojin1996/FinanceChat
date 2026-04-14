# Weather Python Sidecar Design

## Overview

FinanceChat will gain a new weather capability inside the existing chat experience. Users can ask weather questions in natural language inside the conversation view, and the assistant will automatically decide whether to call a weather tool, fetch real-time data, and answer with a natural-language response.

This design intentionally treats weather as the first tool in a broader Python-based tool ecosystem for future financial capabilities. The goal is not only to add weather, but to establish a durable tool architecture that can later support market data, financial statements, news, and other Python-friendly data workflows.

## Requirement Understanding

The requested behavior is:

- users ask about weather directly in chat
- the assistant automatically decides whether a weather tool is needed
- the assistant can answer:
  - current weather
  - short forecast for the next 1-5 days
  - lifestyle guidance such as clothing, umbrella, and air-quality advice
- when the user does not specify a city, the assistant uses IP-based approximate geolocation
- the weather capability should live in a Python sidecar because the long-term product direction is a multi-tool assistant with strong financial tooling

## Goals

- add weather as a real tool rather than prompt-only behavior
- establish a two-stage tool-calling orchestration flow in the main chat pipeline
- keep the user experience inside the existing chat UI
- make Python the home for external data tools
- keep the initial implementation small enough to validate the architecture without overbuilding

## Non-Goals

This version will not include:

- minute-level precipitation forecasting
- severe weather alert aggregation
- background refresh or scheduled updates
- multi-city comparison workflows
- general plugin loading or dynamic third-party tool installation
- financial tools beyond the Python tool runtime scaffolding needed for future expansion

## Assumptions

- FinanceChat remains an Electron + TypeScript desktop app for UI, storage, and orchestration
- Python sidecar functionality is bundled with the application and does not rely on a user-managed Python installation
- the LLM in the current chat stack can reliably produce constrained JSON for tool decisions when prompted carefully
- IP geolocation is approximate and city-level accuracy is acceptable for the first version
- weather data is transient and should not be written into long-term semantic memory
- local conversation history should still preserve weather chat exchanges for user reference

## User Experience

### Supported queries

Examples of intended first-version behavior:

- "Beijing today weather"
- "What is the weather in Shanghai this week?"
- "Should I bring an umbrella today?"
- "How should I dress for the next few days?"

### Response style

The assistant response should:

- identify the resolved city when weather data was fetched
- clearly distinguish between current conditions and forecast
- include practical advice when the data supports it
- mention uncertainty or failure plainly when real-time data cannot be fetched

### Silent tool use

The tool call should happen automatically within the chat flow. The user should not need to press a separate weather button or navigate to another page.

## High-Level Architecture

The design uses a two-stage model workflow coordinated by the Electron main process.

Flow:

1. user sends a chat message
2. main process performs a tool-decision LLM call
3. if no tool is needed, the request falls back to normal chat behavior
4. if the weather tool is selected, the main process calls the Python sidecar
5. the sidecar resolves location, fetches weather and air-quality data, and returns structured JSON
6. main process performs a second LLM call with tool results included as grounded context
7. assistant responds in natural language inside the same chat thread

This keeps tool orchestration in TypeScript while placing external-data logic in Python.

## Components

### TypeScript / Electron

#### ChatService

`ChatService` remains the main orchestration point for a chat request. It will gain a two-stage execution path:

- normal message persistence
- first model call for tool decision
- optional weather tool execution
- second model call for final user-facing answer
- selective memory indexing behavior

#### Tool runtime service

A new main-process service will manage the Python sidecar lifecycle:

- spawn sidecar process on app startup or on first tool request
- perform health checks
- enforce request timeout behavior
- shut the sidecar down cleanly when the app exits

#### Tool client service

A new main-process client will call the Python sidecar over local HTTP using JSON request/response payloads.

Responsibilities:

- call tool endpoints
- validate response shape
- normalize transport errors
- return structured tool results to `ChatService`

#### Prompt builder updates

The existing prompt builder will be expanded to support:

- a tool-decision prompt for first-stage JSON output
- a final-answer prompt that includes structured tool result context

The final-answer prompt must instruct the model to stay grounded in tool output and not invent unavailable weather details.

### Python sidecar

The Python sidecar is the foundation for the future tool ecosystem.

Responsibilities:

- expose a local HTTP API
- implement the first tool: `weather`
- resolve location from user input or IP geolocation
- call weather and air-quality upstream services
- normalize raw upstream payloads into stable internal response shapes

Suggested initial structure:

- `python_tools/main.py`
- `python_tools/models.py`
- `python_tools/server.py`
- `python_tools/tools/weather.py`
- `python_tools/tests/`

The Python code should keep pure transformation logic separate from HTTP and process bootstrapping so that unit tests stay fast and focused.

## Tool Decision Protocol

The first model call must output strict JSON. The allowed result space is intentionally tiny.

Allowed outputs:

```json
{ "tool": "none" }
```

or

```json
{
  "tool": "weather",
  "arguments": {
    "locationQuery": "Shanghai",
    "useIpLocation": false,
    "days": 5,
    "includeLifestyleAdvice": true
  }
}
```

Protocol rules:

- `tool` is limited to `none` or `weather`
- `locationQuery` contains the extracted place name when the user supplied one
- `useIpLocation` is true only when the user did not specify a location
- `days` is limited to the range `1-5`
- `includeLifestyleAdvice` is true for weather questions in this version

If the model returns invalid JSON or an unsupported tool name, the system should treat that as `tool = none` and continue with normal chat behavior.

## Weather Tool Contract

The TypeScript side sees the weather tool as a structured service, not a string formatter.

Example result shape:

```ts
type WeatherToolResult = {
  resolvedLocation: {
    city: string;
    region?: string;
    country: string;
    latitude: number;
    longitude: number;
    timezone: string;
    source: "user-input" | "ip-geolocation";
  };
  current: {
    temperatureC: number;
    apparentTemperatureC?: number;
    weatherCode: number;
    windSpeedKph?: number;
    isDay: boolean;
  };
  forecast: Array<{
    date: string;
    weatherCode: number;
    tempMinC: number;
    tempMaxC: number;
    precipitationProbabilityMax?: number;
  }>;
  airQuality?: {
    aqi?: number;
    pm2_5?: number;
    pm10?: number;
    category?: string;
  };
};
```

The Python sidecar may use richer internal models, but the contract exposed to TypeScript should remain stable and compact.

## Final Answer Grounding

The second model call should not receive raw third-party API responses. Instead, the main process should build a concise grounded weather context containing:

- resolved city and source of location
- current conditions
- 1-5 day forecast summary
- precipitation probability when available
- air-quality summary when available
- instruction to provide practical weather advice
- instruction to acknowledge uncertainty rather than invent details

This protects the final-answer prompt from upstream payload noise and keeps future tests simpler.

## Runtime and Packaging

The Python sidecar should be bundled with the application.

### Development mode

During development, the main process may launch the Python tool server from source for faster iteration.

### Production mode

During packaged app execution, the main process must launch a bundled sidecar executable from application resources. The user should not need an external Python installation.

### Packaging implications

The build pipeline will need to support:

- building the Python sidecar into a distributable executable
- placing the executable into Electron app resources
- updating Electron packaging configuration so the sidecar is shipped outside `asar` where necessary

This design only requires the packaging path to be established. It does not require a generalized packaging framework for every future tool.

## Data Sources

The first tool will use external APIs for:

- forecast weather
- air quality
- IP-based approximate geolocation

The exact upstream providers can be swapped as long as the Python sidecar preserves the same contract toward the TypeScript app.

## Error Handling

### Tool decision failures

If the first-stage tool decision call fails to produce valid JSON:

- do not crash the chat request
- treat the result as `tool = none`
- continue through the normal chat path

### Sidecar runtime failures

If the Python process fails to start, is unhealthy, or times out:

- the app must not crash
- the user-facing response must state that real-time weather data is temporarily unavailable
- the failure should be surfaced in logs for diagnosis

### Partial upstream failures

If weather succeeds but air quality fails:

- return the available weather data
- omit air-quality guidance
- answer with a partial but honest response

If location resolution fails:

- do not fabricate a city
- tell the user that the location could not be determined and ask them to specify a city

## Memory and Persistence Strategy

Weather tool results are time-sensitive and should not pollute semantic memory.

Rules:

- do not index weather tool payloads into long-term vector memory
- do not index weather answers as memory entries when the answer materially depends on transient tool output
- do preserve the conversation transcript in normal conversation history storage

This keeps the app useful for users while preventing stale weather content from being reused as durable knowledge.

## Testing Strategy

Testing must match the layered architecture.

### TypeScript tests

Add or update tests for:

- non-weather prompts do not trigger weather tool execution
- weather prompts trigger the two-stage flow
- invalid tool-decision JSON falls back safely
- sidecar failures degrade gracefully
- weather-backed answers are excluded from memory indexing
- final prompt construction includes normalized weather context

### Python tests

Add tests for:

- tool request validation
- location resolution fallback rules
- weather response normalization
- air-quality normalization
- error mapping for upstream failures

Pure transformation and validation logic should be tested without a running HTTP server whenever possible.

### Smoke verification

Add an end-to-end or close-to-end-to-end check that validates a real chat request like:

- "Should I bring an umbrella today?"

Expected outcome:

- the app resolves a city from IP if needed
- a weather-backed answer is returned
- the answer mentions the resolved location and practical advice

## Acceptance Criteria

The feature is considered complete only if all of the following are true:

- asking for weather in a named city triggers real-time weather lookup and a grounded answer
- asking a weather question without a city uses IP-based approximate geolocation
- the answer includes current weather and a 1-5 day forecast summary
- the answer includes practical advice such as clothing, umbrella, and air-quality guidance when data is available
- failures do not crash the app and are communicated honestly
- weather interactions do not enter long-term semantic memory
- Electron can start, call, and stop the bundled Python sidecar
- the packaging configuration includes the sidecar distribution path

## Risks and Edge Cases

- the first-stage model may misclassify weather intent
- the first-stage model may emit malformed JSON
- IP geolocation may resolve the wrong city or only the broader metro area
- upstream weather APIs may be slow, unavailable, or rate limited
- bundled Python process startup may behave differently between development and packaged builds
- different locales may require response phrasing differences, even if tool data stays language-neutral

## Open Design Decisions Intentionally Deferred

These decisions are intentionally left for implementation planning rather than fixed in this design:

- the exact Python web framework
- the exact sidecar executable build tool
- whether the sidecar is started eagerly on app launch or lazily on first tool use
- the exact upstream weather and geolocation providers, as long as they satisfy the contract

These are implementation details with real trade-offs, but they do not change the core design.

## Implementation Supplement

The following items are not meant to reopen the architecture. They are concrete decisions and guardrails to resolve during implementation so behavior stays consistent across Electron, TypeScript, and Python.

### IP source and privacy

- Decide where the client obtains an approximate public IP: main process only (preferred for a single choke point), renderer with explicit IPC, or delegated entirely to the Python sidecar via an HTTP call from the sidecar to a minimal IP echo service.
- Document what is sent to upstream geolocation providers (IP only vs additional headers) and retain a short privacy note in user-facing copy if IP-derived location is used without an explicit city.
- When IP resolution is unavailable or blocked, fall back to the existing product behavior: ask the user to name a city rather than guessing.

### `weatherCode` semantics

- Fix a single source of truth for mapping numeric `weatherCode` values to human-readable condition labels (for example WMO or provider-specific tables, depending on the chosen upstream).
- Prefer normalizing codes and optional display labels in Python so TypeScript receives stable strings or enums alongside the numeric code, reducing drift between platforms.
- If the upstream changes code definitions, version or document the mapping and add regression tests for representative codes.

### Concurrency, cancellation, and timeouts

- Define a single timeout budget for the sidecar HTTP call and for upstream fetches inside Python; surface partial results or a clear unavailable message when the budget is exceeded.
- For rapid successive messages, decide whether to cancel in-flight tool requests per chat session, ignore overlaps, or deduplicate identical location plus horizon queries within a short window.
- Ensure the UI never blocks indefinitely: the chat request should complete with a graceful degradation path if the sidecar is slow or stuck.

### Secrets, quotas, and logging

- Store API keys and provider credentials outside source control; load them via environment variables, a main-process secrets bridge, or build-time injection appropriate for Electron packaging.
- Never log full upstream responses or secrets; redact tokens and trim verbose payloads in both TypeScript and Python logs.
- Plan for rate limits and quota errors explicitly in the Python layer and map them to stable error categories the main process can turn into user-safe messages.

### Locale and response language

- If the chat UI supports multiple languages, pass an explicit `responseLanguage` or locale code into the second-stage prompt so the model does not assume English.
- Keep tool payloads language-neutral (numbers, codes, city names); only the final natural-language answer should follow the user or app language setting.

## Impacted Areas

Likely TypeScript changes:

- `src/main/services/chatService.ts`
- `src/main/services/prompt.ts`
- `src/main/index.ts`
- `src/shared/types.ts`
- `electron-builder.yml`
- `package.json`
- relevant test files under `tests/`

Likely Python additions:

- `python_tools/` runtime modules
- `python_tools/tests/`

## Rollout Approach

Keep the first delivery narrow:

1. establish Python sidecar runtime
2. implement the weather tool only
3. wire two-stage orchestration
4. add tests for both TypeScript and Python layers
5. verify a smoke path through the chat experience

This yields a working weather feature and a credible base for future financial tools without prematurely building a full plugin platform.
