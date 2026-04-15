# Chat Guided Greeting Design

## Overview

The chat screen currently shows a generic empty state when there are no messages in the current conversation. For a first-time or newly reset session, that leaves the user without a clear next action.

This design replaces the generic empty state with a guided assistant-style welcome block that combines:

- a short greeting
- a compact explanation of what the assistant can help with
- a one-line usage hint
- a row or stack of clickable starter prompts

The goal is to make the assistant feel easier to start using without changing the underlying chat pipeline, conversation storage model, or tool routing behavior.

## Goal

Help users understand how to use the finance assistant immediately after opening a new chat by showing a greeting plus clickable prompt guidance.

## Non-Goals

This design does not include:

- changes to the backend chat service or tool-calling logic
- persistence of a synthetic welcome message into conversation history
- dynamic prompt generation based on holdings, memory, or upstream tool availability
- a multi-step onboarding wizard
- changes to the existing settings, history, or onboarding pages outside the chat empty state

## Requirements

### Functional requirements

- when the chat view has no active messages, the UI must show a guided greeting instead of only the current generic empty state
- the guided greeting must include both instructional copy and clickable starter prompts
- clicking a starter prompt must behave like submitting a normal user message
- once the user sends a real message, the guided greeting must disappear and the standard message stream must take over
- starting a new chat must show the guided greeting again

### Product requirements

- the greeting should feel like the assistant speaking first, not like a settings panel or documentation block
- the copy should help the user understand supported finance use cases quickly
- the starter prompts should be concrete and immediately usable
- the design should stay lightweight and not overwhelm the empty screen

### Quality requirements

- existing send flow, stop flow, and live token rendering must continue to work unchanged
- the guidance must support both `zh-CN` and `en-US`
- the change should be covered by renderer-level tests for both visibility and click behavior

## Current State

The chat page currently renders this branch when `messages.length === 0`:

- an icon
- `chat.emptyTitle`
- `chat.emptySubtitle`

This is visually clean but does not show the assistant's capabilities or offer a direct next step. Users must infer what to ask and type their first request from scratch.

## Proposed Experience

### Display condition

Show the guided greeting only when:

- the user is in the chat view
- the current message list is empty

This keeps the feature tightly scoped to true empty-chat situations and avoids mixing tutorial content into active conversations or saved history.

### Visual structure

Replace the current empty state block with a guided empty-chat layout composed of:

1. an assistant-style greeting card
2. a short explanatory line introducing the starter prompts
3. a starter prompt chip group

The greeting card should visually align with the assistant message language already used in the chat stream so the user perceives this as the assistant opening the conversation.

### Greeting content

The greeting card should communicate:

- who the assistant is
- what it can help with
- an invitation to choose a starting point

For Chinese, the initial direction should stay close to the user's screenshot and current product scope. Example copy:

- greeting: `你好，我是 FinanceHub 智能理财助手，专注 A 股市场。`
- capabilities: `我可以帮你查看个股信息、分析基本面和财报、梳理行情与消息面，并根据你的目标整理投资思路。`
- handoff: `你可以直接输入问题，也可以先点下面的示例。`

English copy should match the same meaning rather than translating word for word mechanically.

### Starter prompts

The starter prompts should be shown as clickable chips or pill buttons below the greeting copy.

Recommended `zh-CN` starter prompts for `v1`:

- `今天大盘怎么看？`
- `帮我分析一下贵州茅台的基本面`
- `看看宁德时代最近三天的消息面`
- `给我一份稳健型投资建议`

Recommended `en-US` equivalents:

- `What is the market doing today?`
- `Analyze Kweichow Moutai's fundamentals`
- `Summarize CATL news from the last 3 days`
- `Give me a conservative investment suggestion`

The prompts should be concise, readable, and broad enough to advertise the tool surface already available in the app.

## Interaction Design

### Clicking a starter prompt

When the user clicks a starter prompt:

- the prompt text is submitted through the existing `onSend` path
- the UI behaves exactly as if the user typed and submitted that text manually
- the greeting disappears because the chat is no longer empty

This keeps the feature low-risk by reusing the current send flow instead of introducing a special starter-prompt code path.

### Manual typing

If the user ignores the prompts and types into the composer manually:

- no extra behavior is required
- the greeting disappears after the first message is sent

### New chat reset

When the user creates a new chat:

- the empty message list is restored
- the guided greeting becomes visible again

This makes the feature reusable instead of a one-time onboarding artifact.

## Architecture

### Preferred implementation approach

Implement the guided greeting as a renderer-only empty-state component rather than a persisted assistant message.

Why this is the preferred approach:

- it avoids polluting conversation history with non-user-facing scaffolding
- it avoids backend and storage changes
- it keeps the starter prompts local to the UI state where they belong
- it is easy to test with current renderer mocks

### Likely file impact

- `src/renderer/src/App.tsx`
  - replace the current empty-chat markup with a guided greeting component or helper render branch
  - wire prompt-chip clicks to the existing `onSend`
- `src/renderer/src/styles.css`
  - add styles for the guided greeting card and prompt chips
- `src/shared/i18n.ts`
  - add translation keys for guided greeting copy
- `tests/appRenderer.test.tsx`
  - verify the guided greeting appears in an empty chat and disappears after sending
- `tests/messageBlock.test.tsx`
  - only update if common assistant-like styling is shared with existing message markup

### Translation strategy

Simple sentence copy should live in `src/shared/i18n.ts`.

The starter prompt list should use a small language-aware helper instead of forcing arrays into the current `translate()` string contract. This avoids bending the current i18n layer into an awkward shape just for one grouped UI element.

## Error Handling and Edge Cases

- if the app opens directly into an existing conversation with messages, no guided greeting should appear
- if sending fails after the user clicks a starter prompt, the existing error rendering path should remain responsible for feedback
- if the UI language changes, the next render of the empty chat should show the correct localized greeting and prompts
- if the user rapidly clicks multiple prompts, existing send-state protections should continue to prevent invalid duplicate submissions where already enforced

## Testing Plan

### Renderer tests

Add or update renderer coverage for:

- guided greeting renders when onboarding is complete and chat is empty
- starter prompt labels render for the active language
- clicking a starter prompt calls the existing send flow and moves the chat out of the empty state

### Regression focus

Ensure the following continue to behave normally:

- existing chat composer rendering
- live tool trace rendering in active chats
- onboarding screen behavior before `onboarded = true`

## Acceptance Criteria

The work counts as complete when:

- a new or reset chat shows a greeting that explains how to use the assistant
- the greeting includes both instructional copy and clickable starter prompts
- clicking a starter prompt submits a normal chat request
- the guidance is localized for supported app languages
- renderer tests cover the new empty-chat experience

## Out of Scope Follow-Ups

If this pattern works well, future iterations could add:

- prompts personalized by recent conversations or imported documents
- prompt suggestions that reflect available tools or missing setup
- richer empty-chat cards with icons or grouped categories

Those are explicitly out of scope for this change.
