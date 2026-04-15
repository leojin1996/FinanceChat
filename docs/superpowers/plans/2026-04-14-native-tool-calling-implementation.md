# Native Tool Calling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the weather-specific routing path with a reusable native Ollama tool-calling loop, while surfacing live debug traces in the renderer.

**Architecture:** Add shared tool-trace types, a reusable main-process tool registry, and native Ollama tool support in the client. Refactor `ChatService` into a bounded tool loop that emits trace events and reuses the weather sidecar through the registry. Extend the preload bridge and renderer to show per-message trace entries in a debug-friendly panel.

**Tech Stack:** Electron, React, TypeScript, Vitest, Ollama chat API, Python weather sidecar

---

## File Structure

- Create: `src/main/services/toolRegistry.ts`
  Purpose: define registered tools, native Ollama tool schemas, validation, execution, and summary helpers.
- Modify: `src/shared/types.ts`
  Purpose: add tool-trace types, tool-capable chat message shapes, and IPC payloads.
- Modify: `src/main/services/ollamaClient.ts`
  Purpose: add native tool-calling request/response support for `/api/chat`.
- Modify: `src/main/services/prompt.ts`
  Purpose: build native tool loop system messages instead of the weather-only final grounding prompt path.
- Modify: `src/main/services/chatService.ts`
  Purpose: run the bounded native tool loop, emit trace events, preserve weather memory guardrails, and persist trace output.
- Modify: `src/main/ipc.ts`
  Purpose: emit `chat.trace` to the renderer.
- Modify: `src/preload/index.ts`
  Purpose: expose `chat.onTrace`.
- Modify: `src/renderer/src/api.ts`
  Purpose: type-safe renderer bridge for trace events.
- Modify: `src/renderer/src/App.tsx`
  Purpose: merge live trace entries into the active assistant message and render the tool trace panel.
- Modify: `tests/chatService.test.ts`
  Purpose: cover native single-tool loop, multi-turn loop, unknown tools, invalid args, and failures.
- Modify: `tests/appRenderer.test.tsx`
  Purpose: verify tool trace rendering.
- Create: `tests/toolRegistry.test.ts`
  Purpose: validate tool registry schemas, argument normalization, and execution summaries.
- Modify: `tests/ollamaClient.test.ts`
  Purpose: validate tool-calling request/response parsing.

## Acceptance Criteria Mapping

- Native Ollama `tools` requests are supported by the client and main chat flow.
- Weather runs through the registry, not chat-service special-case orchestration.
- Bounded multi-turn tool loop works for success and failure paths.
- Tool traces stream to the renderer and are visible under assistant messages.
- Weather semantic-memory isolation remains intact.
- `npm test` and `npm run build` pass.

## Task 1: Shared Types And Registry Contract

**Files:**
- Modify: `src/shared/types.ts`
- Create: `src/main/services/toolRegistry.ts`
- Test: `tests/toolRegistry.test.ts`

- [x] **Step 1: Write the failing tool-registry tests**

```ts
import { describe, expect, it, vi } from "vitest";
import { createToolRegistry } from "@main/services/toolRegistry";

describe("toolRegistry", () => {
  it("exposes weather as an Ollama function tool definition", () => {
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      }
    });
    const defs = registry.listDefinitions();
    expect(defs[0]?.function?.name).toBe("weather.get_weather");
  });

  it("normalizes and executes weather tool arguments", async () => {
    const callWeather = vi.fn(async () => ({ ok: true, result: { resolvedLocation: { city: "Beijing", country: "China", latitude: 1, longitude: 2, timezone: "Asia/Shanghai", source: "user-input" }, current: { temperatureC: 12, weatherCode: 0, isDay: true }, forecast: [] } }));
    const registry = createToolRegistry({ weather: { callWeather } });
    await registry.execute("weather.get_weather", { locationQuery: "Beijing", days: 3 }, undefined);
    expect(callWeather).toHaveBeenCalled();
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/toolRegistry.test.ts`
Expected: FAIL because `toolRegistry.ts` and `createToolRegistry` do not exist yet.

- [x] **Step 3: Add shared trace and tool-call types**

```ts
export interface ToolTraceEntry {
  id: string;
  step: "model_tool_call_requested" | "tool_call_started" | "tool_call_succeeded" | "tool_call_failed" | "agent_loop_completed";
  toolName?: string;
  callId?: string;
  round: number;
  argumentsJson?: string;
  resultJson?: string;
  summary?: string;
  error?: string;
  createdAt: string;
}

export interface ChatTraceEvent {
  requestId: string;
  conversationId: string;
  messageId: string;
  entry: ToolTraceEntry;
}
```

- [x] **Step 4: Implement the minimal tool registry**

```ts
export function createToolRegistry(deps: { weather: { callWeather(args: WeatherToolArguments, signal?: AbortSignal): Promise<WeatherToolResponse> } }) {
  const weather = {
    type: "function" as const,
    function: {
      name: "weather.get_weather",
      description: "Get current weather, short forecast, and air quality for a place or approximate IP location.",
      parameters: {
        type: "object",
        properties: {
          locationQuery: { type: "string" },
          useIpLocation: { type: "boolean" },
          days: { type: "integer", minimum: 1, maximum: 5 },
          includeLifestyleAdvice: { type: "boolean" }
        },
        required: ["locationQuery", "useIpLocation", "days", "includeLifestyleAdvice"]
      }
    }
  };
  return {
    listDefinitions: () => [weather],
    async execute(name: string, rawArgs: unknown, signal?: AbortSignal) {
      if (name !== "weather.get_weather") throw new Error(`Unknown tool: ${name}`);
      const args = normalizeWeatherArgs(rawArgs);
      const result = await deps.weather.callWeather(args, signal);
      return { args, result };
    }
  };
}
```

- [x] **Step 5: Run test to verify it passes**

Run: `npm test -- tests/toolRegistry.test.ts`
Expected: PASS with the new registry and type coverage in place.

## Task 2: Native Tool Support In Ollama Client

**Files:**
- Modify: `src/main/services/ollamaClient.ts`
- Test: `tests/ollamaClient.test.ts`

- [x] **Step 1: Write the failing client tests for native tool calls**

```ts
it("sends tools to /api/chat and returns tool_calls", async () => {
  const fetchImpl = vi.fn(async () =>
    new Response(JSON.stringify({
      message: {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            type: "function",
            function: { index: 0, name: "weather.get_weather", arguments: { locationQuery: "Beijing", useIpLocation: false, days: 3, includeLifestyleAdvice: true } }
          }
        ]
      }
    }), { status: 200, headers: { "content-type": "application/json" } })
  );
  const client = new OllamaClient("http://127.0.0.1:11434", fetchImpl);
  const result = await client.chatWithTools({ model: "gemma4:e2b", messages: [{ role: "user", content: "北京天气怎么样" }], tools: [] });
  expect(result.message.toolCalls?.[0]?.function.name).toBe("weather.get_weather");
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/ollamaClient.test.ts`
Expected: FAIL because `chatWithTools` and tool-call parsing do not exist.

- [x] **Step 3: Add minimal tool-call response support**

```ts
export interface OllamaToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface OllamaToolCall {
  type: "function";
  function: {
    index?: number;
    name: string;
    arguments: Record<string, unknown>;
  };
}

export interface ChatWithToolsResult {
  message: {
    role: "assistant";
    content: string;
    thinking?: string;
    toolCalls?: OllamaToolCall[];
  };
}
```

- [x] **Step 4: Implement `chatWithTools`**

```ts
async chatWithTools(input: {
  model: string;
  messages: Array<Record<string, unknown>>;
  tools: OllamaToolDefinition[];
  options: ChatOnceInput["options"];
  signal?: AbortSignal;
}): Promise<ChatWithToolsResult> {
  const response = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, stream: false })
  });
  const body = await response.json();
  return {
    message: {
      role: "assistant",
      content: body.message?.content ?? "",
      thinking: body.message?.thinking ?? "",
      toolCalls: body.message?.tool_calls?.map((call: any) => ({
        type: "function",
        function: {
          index: call.function?.index,
          name: call.function?.name,
          arguments: call.function?.arguments ?? {}
        }
      }))
    }
  };
}
```

- [x] **Step 5: Run test to verify it passes**

Run: `npm test -- tests/ollamaClient.test.ts`
Expected: PASS with native tool request/response coverage.

## Task 3: Refactor ChatService Into A Native Tool Loop

**Files:**
- Modify: `src/main/services/prompt.ts`
- Modify: `src/main/services/chatService.ts`
- Modify: `tests/chatService.test.ts`

- [x] **Step 1: Write the failing chat-service tests for the tool loop**

```ts
it("runs a native tool loop and returns the model's post-tool answer", async () => {
  const chatWithTools = vi
    .fn()
    .mockResolvedValueOnce({
      message: {
        role: "assistant",
        content: "",
        toolCalls: [{ type: "function", function: { name: "weather.get_weather", arguments: { locationQuery: "Beijing", useIpLocation: false, days: 3, includeLifestyleAdvice: true } } }]
      }
    })
    .mockResolvedValueOnce({
      message: { role: "assistant", content: "北京现在 15.1C，空气质量较差。" }
    });
  // create service with registry-backed weather tool and assert the second response becomes assistant content
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/chatService.test.ts`
Expected: FAIL because `ChatService` still uses the old weather-specific routing path.

- [x] **Step 3: Replace weather-specific branching with a bounded loop**

```ts
for (let round = 1; round <= 4; round += 1) {
  const response = await this.decisionClient.chatWithTools({
    model: settings.chatModel,
    messages: loopMessages,
    tools: this.toolRegistry.listDefinitions(),
    options,
    signal: abortController.signal
  });
  if (!response.message.toolCalls?.length) {
    assistantMessage.content = response.message.content;
    assistantMessage.thinking = response.message.thinking;
    pushTrace({ step: "agent_loop_completed", round, summary: "Model returned final content." });
    break;
  }
  loopMessages.push(toAssistantToolCallMessage(response.message.toolCalls));
  for (const call of response.message.toolCalls) {
    await executeToolAndAppendToolMessage(call, round);
  }
}
```

- [x] **Step 4: Preserve guardrails and simplify prompts**

```ts
const likelyWeatherQuery = inferWeatherToolDecision(request.content) !== null;
const retrievedSources = await this.knowledgeClient.search(request.content, settings, {
  memoryEnabled: request.memoryEnabled && !likelyWeatherQuery,
  knowledgeEnabled: request.knowledgeEnabled,
  documentLimit: 6,
  memoryLimit: 4
});
if (!likelyWeatherQuery) {
  await this.knowledgeClient.indexMemory(...);
}
```

- [x] **Step 5: Run test to verify it passes**

Run: `npm test -- tests/chatService.test.ts`
Expected: PASS with loop, failure, and guardrail cases covered.

## Task 4: IPC Trace Events And Renderer UI

**Files:**
- Modify: `src/main/ipc.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/api.ts`
- Modify: `src/renderer/src/App.tsx`
- Test: `tests/appRenderer.test.tsx`

- [x] **Step 1: Write the failing renderer test for trace visibility**

```tsx
it("renders tool trace entries under assistant messages", async () => {
  render(<MessageBlock message={{
    id: "m1",
    role: "assistant",
    content: "北京现在 15.1C。",
    createdAt: "2026-04-14T10:00:00.000Z",
    toolTrace: [
      { id: "t1", step: "model_tool_call_requested", toolName: "weather.get_weather", round: 1, createdAt: "2026-04-14T10:00:01.000Z", argumentsJson: "{\"locationQuery\":\"Beijing\"}" }
    ]
  }} t={(key) => key} />);
  expect(screen.getByText(/weather.get_weather/)).toBeInTheDocument();
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/appRenderer.test.tsx`
Expected: FAIL because `toolTrace` is neither typed nor rendered.

- [x] **Step 3: Add IPC and preload support for `chat.trace`**

```ts
onTrace: (callback: (event: ChatTraceEvent) => void) => on("chat.trace", callback)
```

- [x] **Step 4: Render the trace panel**

```tsx
function ToolTrace({ entries }: { entries: ToolTraceEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="tool-trace">
      {entries.map((entry) => (
        <div key={entry.id}>
          <strong>{entry.toolName ?? entry.step}</strong>
          {entry.argumentsJson ? <pre>{entry.argumentsJson}</pre> : null}
          {entry.resultJson ? <pre>{entry.resultJson}</pre> : null}
          {entry.error ? <p>{entry.error}</p> : null}
        </div>
      ))}
    </div>
  );
}
```

- [x] **Step 5: Run test to verify it passes**

Run: `npm test -- tests/appRenderer.test.tsx`
Expected: PASS with visible trace output.

## Task 5: Full Verification And Completion Audit

**Files:**
- Modify: `docs/superpowers/plans/2026-04-14-native-tool-calling-implementation.md`

- [x] **Step 1: Run the targeted tool and loop test suite**

Run: `npm test -- tests/toolRegistry.test.ts tests/ollamaClient.test.ts tests/chatService.test.ts tests/appRenderer.test.tsx`
Expected: PASS.

- [x] **Step 2: Run the full unit test suite**

Run: `npm test`
Expected: PASS with zero failing files.

- [x] **Step 3: Run the production build**

Run: `npm run build`
Expected: PASS with Electron/Vite bundles generated successfully.

- [x] **Step 4: Update this plan with checked boxes**

```md
- [x] Step completed with verification
```

- [x] **Step 5: Summarize completion audit**

```md
Initial checklist, final checklist status, files changed, tests updated, verification run, remaining risks, acceptance criteria review.
```
