# Native Tool Calling Design

## Overview

FinanceChat currently uses a two-stage weather-specific orchestration flow:

1. ask the model whether weather is needed
2. call the weather tool when selected
3. run a final answer generation pass

The next step is to evolve this into a general-purpose tool-using assistant that supports native tool calling through Ollama's chat API. The first concrete tool will remain weather, but the architecture should make it straightforward to add future finance-oriented tools such as market data, company fundamentals, and news.

This design chooses native tool calling over an application-defined ReAct text protocol. The model will receive explicit tool schemas, return structured tool calls, and participate in a bounded multi-turn agent loop managed by the Electron main process.

## Goal

Implement a native Ollama tool-calling loop with a reusable tool registry and a debug-friendly execution trace in the UI.

## Non-Goals

This design does not include:

- arbitrary plugin loading from third parties
- parallel tool execution
- autonomous long-horizon planning beyond bounded tool loops
- automatic cleanup of historical bad memory entries
- financial tools beyond the registry scaffolding needed to support them

## Requirements

### Functional requirements

- the main chat flow must support Ollama native tool calling
- tools must be registered through a reusable registry, not hard-coded weather branching
- weather must be migrated into the registry as the first tool
- the main process must support multi-turn tool execution loops until the model stops requesting tools or a safety limit is reached
- tool failures must be surfaced back to the model in structured form
- the renderer must show a debug-friendly trace including tool call requests, arguments, results, and failures

### Product requirements

- normal chat should still work when no tool is needed
- weather guardrails added earlier should remain in place as a fallback and memory isolation mechanism
- the user should be able to understand what tool was invoked and what happened without opening logs

### Quality requirements

- tool execution must be bounded by a max loop count
- unknown tools and invalid arguments must fail safely
- the design must be easy to extend with future finance tools
- tests must cover multi-turn tool flow, failure paths, and renderer trace output

## Architecture

The design introduces four coordinated layers:

1. **Tool registry**
   A main-process registry describing every supported tool with:
   - stable tool name
   - human/model-facing description
   - JSON schema for native Ollama tool definitions
   - argument validation
   - execution handler
   - trace summarization helpers

2. **Agent loop in `ChatService`**
   The chat service becomes the orchestrator for native tool use:
   - gather local context
   - send initial model request with tool definitions
   - inspect assistant tool calls
   - execute tool handlers
   - append `assistant` tool-call messages and `tool` result messages
   - re-query the model until completion or loop cap

3. **Trace event stream**
   The main process emits structured tool-trace events while the loop runs, allowing the renderer to show live execution details without forcing everything into `thinking`.

4. **Renderer trace UI**
   Assistant messages render an expandable or always-visible debug panel showing each tool step, arguments, outcomes, and timestamps.

## Why Native Tool Calling

Native tool calling is preferable here because:

- Ollama already supports tool schemas and structured tool call results
- it removes the need to parse free-form ReAct action text
- it gives a cleaner path to multiple future tools
- it reduces prompt fragility compared with custom JSON or action-text conventions

The existing weather heuristic fallback will remain as a guardrail, not as the primary orchestration protocol.

## Data Model Changes

### Shared chat message shape

`Message` should gain a trace payload for assistant messages:

- `toolTrace?: ToolTraceEntry[]`

`ToolTraceEntry` should be added as a shared type with fields similar to:

- `id: string`
- `step: "model_tool_call_requested" | "tool_call_started" | "tool_call_succeeded" | "tool_call_failed" | "agent_loop_completed"`
- `toolName?: string`
- `callId?: string`
- `round: number`
- `argumentsJson?: string`
- `resultJson?: string`
- `summary?: string`
- `error?: string`
- `createdAt: string`

This keeps debug information structured and renderer-friendly.

### IPC event shape

Add a new event:

- `chat.trace`

Payload shape:

- `requestId`
- `conversationId`
- `messageId`
- `entry: ToolTraceEntry`

This allows the renderer to update the active assistant message incrementally while the loop is running.

## Tool Registry Design

Create a new main-process service, for example:

- `src/main/services/toolRegistry.ts`

Responsibilities:

- return Ollama-compatible tool definitions
- validate and normalize model-provided arguments
- execute tool handlers
- produce concise structured success and failure payloads

Suggested interface:

```ts
interface RegisteredTool<TArgs = unknown, TResult = unknown> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  validate(input: unknown): TArgs;
  execute(args: TArgs, signal?: AbortSignal): Promise<TResult>;
  summarizeResult(result: TResult): string;
  summarizeError(error: unknown): string;
}
```

The registry should expose:

- `listDefinitions()`
- `has(name)`
- `execute(name, rawArgs, signal)`

## Weather Tool Migration

The current weather sidecar integration remains the execution backend.

Instead of hard-coding weather in `ChatService`, create a registered tool:

- tool name: `weather.get_weather`
- handler: wraps `WeatherToolsClient.callWeather`
- validator: normalizes `locationQuery`, `useIpLocation`, `days`, `includeLifestyleAdvice`
- trace summary: concise location and success/failure summary

This preserves the current Python sidecar investment while making weather just one tool among many.

## Chat Loop Design

### Input preparation

Before calling the model:

- load settings
- detect whether the prompt is likely weather-related using the existing heuristic
- retrieve local document context
- continue to suppress semantic-memory retrieval for weather-like prompts

### Model loop

`ChatService.send()` should become a bounded loop:

1. Build initial messages:
   - system prompt
   - local context block
   - conversation history
2. Include `tools` definitions in the Ollama chat request.
3. Read model output.
4. If the assistant returns no tool calls:
   - stream/display final content
   - finish the request
5. If the assistant returns tool calls:
   - add a trace entry for each requested call
   - validate and execute each tool sequentially
   - append assistant tool-call message to the loop transcript
   - append `role=tool` result messages
   - continue to the next round
6. Stop if loop count exceeds the configured maximum, then ask the model to finish with the evidence already gathered or emit a structured failure summary.

### Safety bounds

The loop should enforce:

- maximum rounds, for example `4`
- sequential execution only
- cancellation propagation through `AbortSignal`
- graceful handling of malformed tool arguments

## Prompt Design

The old weather-only routing prompt becomes unnecessary as the primary path.

Prompt changes should instead focus on:

- instructing the assistant to use tools when they can materially improve correctness
- instructing the assistant to avoid inventing facts when tools fail or are unavailable
- instructing the assistant to synthesize tool outputs naturally after tool results are supplied

The model should see:

- system prompt
- local context block
- prior chat messages
- tool definitions
- tool result messages from previous rounds

The app should not rely on parsing free-form ReAct text.

## Renderer UX

Because the chosen mode is debug-friendly, trace data should be visible in the chat view.

For each assistant message:

- keep existing `thinking` display
- keep existing content display
- add a `tool trace` section

The trace section should show flat, readable entries such as:

- `Round 1: model requested weather.get_weather`
- `Args: {"locationQuery":"Beijing","days":3,...}`
- `Tool succeeded: current 15.1C in Beijing`
- `Round 2: agent loop completed`

The goal is to make the tool path inspectable without overwhelming the user with raw protocol internals.

## Error Handling

### Unknown tool name

If the model requests a tool not in the registry:

- create a failure trace entry
- append a structured tool error message back into the loop
- allow the model one chance to recover or answer without the tool

### Invalid arguments

If validation fails:

- create a failure trace entry
- return a structured tool error message with a concise reason
- continue the loop

### Tool runtime failure

If the tool backend fails:

- create a failure trace entry
- send a structured failure payload back to the model
- let the model explain the limitation honestly

### Loop exhaustion

If max rounds are reached:

- emit a trace entry noting exhaustion
- stop further tool execution
- return a safe user-facing fallback answer if possible

## Memory Behavior

The earlier weather guardrails should stay:

- weather-like prompts do not retrieve semantic-memory entries
- weather-like prompts do not write semantic-memory entries

This remains important even after native tool calling because it prevents historical failure answers from biasing tool-eligible questions.

For non-weather prompts, memory behavior should remain unchanged in this iteration.

## Testing Strategy

### Unit tests

- registry returns correct tool definitions
- weather tool validator normalizes arguments correctly
- trace entry builders produce expected shapes
- loop bound logic stops after the configured maximum

### Integration tests

- single-round tool call with successful weather result
- multi-round loop where the model asks for a tool, receives tool output, then produces final content
- unknown tool request
- invalid tool arguments
- tool execution failure
- cancellation during tool execution

### Renderer tests

- assistant messages render tool trace entries
- trace updates append incrementally while a request is active
- normal assistant messages still render correctly without tool trace

### Verification

At minimum, implementation should be verified with:

- focused Vitest runs for registry, chat service, and renderer updates
- full `npm test`
- full `npm run build`

## Rollout Strategy

Implement in small, reviewable stages:

1. add shared trace types
2. add tool registry with weather registered
3. extend Ollama client for native tools and non-streaming loop support
4. refactor `ChatService` to use the native tool loop
5. add IPC trace events
6. update renderer to show tool traces
7. verify tests and build

## Risks

- Ollama model behavior may vary by model family; some models may be less reliable at native tool selection than others
- stream handling gets more complex when a request may alternate between assistant content and tool calls
- renderer state management must merge token events and trace events cleanly for the same in-flight assistant message

## Open Decisions Resolved

- **Protocol:** native Ollama tool calling
- **Scope:** build a reusable registry, not weather-only plumbing
- **UX:** debug-friendly visible tool trace in the chat UI
- **Fallback:** keep weather heuristic fallback as a safety net

## Definition Of Done

This feature is complete when:

- FinanceChat can run a native Ollama tool-calling loop
- weather is implemented through the registry rather than hard-coded orchestration
- tool traces appear in the UI for in-flight and completed assistant messages
- tests cover primary and failure paths
- build and test verification pass cleanly
