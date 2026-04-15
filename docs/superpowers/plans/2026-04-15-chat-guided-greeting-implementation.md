# Chat Guided Greeting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the empty chat placeholder with a guided assistant greeting that includes localized usage hints and clickable starter prompts.

**Architecture:** Keep this feature renderer-only. Build a small guided empty-chat component in `App.tsx`, feed it localized copy plus a language-aware starter prompt list, and reuse the existing `send()` path when a prompt chip is clicked so conversation creation, streaming, and persistence remain unchanged.

**Tech Stack:** Electron, React, TypeScript, CSS, Vitest, Testing Library

---

## Requirement Understanding

- A new or reset chat should not feel blank after onboarding.
- The assistant should proactively explain what it can help with.
- Users should be able to start with either typed input or a clickable example prompt.
- The prompt click path must behave exactly like a normal submitted user message.

## Assumptions

- This change only targets the empty chat state after onboarding, not the onboarding screen itself.
- Starter prompts can be static per language for `v1`.
- Reusing the existing `send()` function is preferable to creating a separate starter-prompt request path.
- Existing send-state protections are sufficient for prompt-click interactions.

## Impacted Files

- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/styles.css`
- Modify: `src/shared/i18n.ts`
- Modify: `tests/appRenderer.test.tsx`

## Acceptance Criteria

- An empty chat shows a greeting card instead of only the current generic placeholder.
- The greeting includes instructional copy and clickable starter prompts.
- Clicking a starter prompt submits a normal chat request and exits the empty state.
- The feature is localized for both `zh-CN` and `en-US`.
- Renderer tests cover visibility and click behavior.

## Risks And Edge Cases

- The empty state must not appear inside existing conversations with saved messages.
- Prompt clicks must not bypass the current optimistic send path or break pending-request handling.
- Adding grouped starter prompts to the current i18n layer should stay simple and not overcomplicate `translate()`.
- The visual treatment should look like assistant guidance, not a separate dashboard card.

## Out Of Scope

- Dynamic prompts based on portfolio, history, or provider readiness
- Persisting a synthetic welcome message in stored conversations
- Backend or tool-routing changes
- Rich category tabs or multi-step onboarding flows

## Checklist

### Task 1: Red Tests For Empty-Chat Guidance

**Files:**
- Modify: `tests/appRenderer.test.tsx`

- [x] Add a failing renderer test that verifies the guided greeting copy and starter prompts render when onboarding is complete and the current chat is empty.
- [x] Add a failing renderer test that clicks a starter prompt, verifies `api.chat.send()` receives the prompt text, and confirms the empty-state guidance is replaced by real chat content.
- [x] Run: `npm test -- tests/appRenderer.test.tsx`

### Task 2: Localized Guided Greeting Data

**Files:**
- Modify: `src/shared/i18n.ts`
- Modify: `src/renderer/src/App.tsx`

- [x] Add concrete translation keys for the greeting headline, capability summary, and prompt handoff copy in both supported languages.
- [x] Add a small language-aware helper in `App.tsx` that returns the starter prompt list for `zh-CN` and `en-US` without changing the existing `translate()` contract.
- [x] Re-run: `npm test -- tests/appRenderer.test.tsx`

### Task 3: Guided Empty-Chat UI And Prompt Submission

**Files:**
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/styles.css`

- [x] Replace the current empty chat placeholder branch with a guided assistant-style card plus prompt chips.
- [x] Wire each prompt chip to the existing `onSend` callback and disable prompt interaction while a request is already pending.
- [x] Add CSS for the greeting card, helper copy, and prompt chips that fits the current visual language.
- [x] Run: `npm test -- tests/appRenderer.test.tsx`

### Task 4: Regression Verification And Audit

**Files:**
- Modify: `tests/appRenderer.test.tsx`

- [x] Re-run the renderer regression test that merges live tool trace events to confirm the empty-state change does not break active chat rendering.
- [x] Run: `npm test -- tests/appRenderer.test.tsx tests/messageBlock.test.tsx`
- [x] If targeted tests pass, run: `npm test`
- [x] Audit the final acceptance criteria against the implemented behavior and record any remaining gaps honestly.
