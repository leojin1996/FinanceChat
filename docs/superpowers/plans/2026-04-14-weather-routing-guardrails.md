# Weather Routing Guardrails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make obvious weather queries reliably use the weather tool, while preventing failed weather answers from polluting or re-entering semantic memory.

**Architecture:** Keep the existing two-stage chat flow in `ChatService`, but add a deterministic weather-intent fallback alongside the model-based tool decision. Use the same detector to disable memory retrieval/indexing for weather-like prompts and add lightweight runtime logs around routing/fallback outcomes.

**Tech Stack:** Electron, TypeScript, Vitest, local Python weather sidecar

---

## Requirement Understanding

- Obvious weather prompts such as `北京天气怎么样` should still reach the weather tool when the routing LLM returns `none`, invalid JSON, or errors.
- Weather prompts should not retrieve old semantic-memory weather failures into the prompt.
- Weather prompts should not write their assistant output into semantic memory.
- The runtime should emit enough logs to explain whether a weather answer came from model routing, heuristic fallback, or normal chat.

## Assumptions

- This plan only targets obvious weather prompts, not every indirect or multi-intent phrasing.
- Existing historical memory entries remain on disk for now; this work blocks future contamination and future retrieval for weather-like prompts.
- Existing weather tool and sidecar contracts remain unchanged.

## Impacted Files

- Modify: `src/main/services/toolDecision.ts`
- Modify: `src/main/services/chatService.ts`
- Modify: `tests/toolDecision.test.ts`
- Modify: `tests/chatService.test.ts`

## Acceptance Criteria

- A weather-like prompt can still trigger the weather tool when model routing output is unusable.
- A weather-like prompt disables semantic-memory retrieval in `knowledgeClient.search`.
- A weather-like prompt does not call `knowledgeClient.indexMemory`.
- Tests cover fallback routing, memory isolation, and non-weather regression behavior.

## Risks And Edge Cases

- Heuristic location extraction may be conservative; unknown locations should fall back to IP-based lookup instead of guessing a wrong city.
- Overly broad keywords could misclassify unrelated prompts; tests must keep unrelated prompts on the normal path.
- Logging must stay lightweight and not change user-visible responses.

## Out Of Scope

- Automatic cleanup of existing `memory.jsonl` weather entries
- New UI for tool routing diagnostics
- Generalized multi-tool routing beyond weather

## Checklist

### Task 1: Red Tests For Routing Guardrails

**Files:**
- Modify: `tests/toolDecision.test.ts`
- Modify: `tests/chatService.test.ts`

- [x] Add a failing pure test proving obvious weather prompts produce deterministic fallback tool arguments.
- [x] Add a failing chat-service test proving a weather-like prompt still calls `callWeather` when model routing returns `{"tool":"none"}`.
- [x] Add a failing chat-service test proving weather-like prompts disable semantic-memory retrieval and skip semantic-memory indexing.

### Task 2: Implement Minimal Fallback Logic

**Files:**
- Modify: `src/main/services/toolDecision.ts`
- Modify: `src/main/services/chatService.ts`

- [x] Add a shared weather-intent detector and conservative argument inference helper.
- [x] Wire the detector into `ChatService` before retrieval so weather-like prompts disable semantic-memory search.
- [x] Use the detector as a fallback when model routing output is invalid, `none`, or throws.
- [x] Skip semantic-memory indexing when a prompt is weather-like, even if the flow ultimately avoids the normal memory path.

### Task 3: Diagnostics And Verification

**Files:**
- Modify: `src/main/services/chatService.ts`

- [x] Add runtime logs for routing parse failures, heuristic fallback activation, and weather tool response summary.
- [x] Run `npm test -- tests/toolDecision.test.ts tests/chatService.test.ts`.
- [x] Run `npm test` if the targeted tests pass cleanly.
