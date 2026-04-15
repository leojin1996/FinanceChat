# Message Markdown Rendering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render common assistant response markdown such as bold text and lists instead of showing raw `**` and `*` markers.

**Architecture:** Keep rendering safe and local to the renderer. Add a tiny markdown formatter for assistant message text only, limited to paragraphs, bold spans, unordered lists, and ordered lists, then style those blocks inside the existing chat bubble.

**Tech Stack:** React, TypeScript, CSS, Vitest, Testing Library

---

## Requirement Understanding

- Assistant answers currently display markdown markers like `**核心发现**` as plain text.
- The visible regression is in renderer display, not model output.
- The immediate UX goal is to make common finance answers readable without adding unsafe HTML rendering.

## Assumptions

- We only need a safe subset of markdown for now.
- Assistant messages are the primary target; user messages can remain plain text.
- No third-party markdown dependency is required for this fix.

## Impacted Files

- Create: `src/renderer/src/renderAssistantMarkdown.tsx`
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/styles.css`
- Modify: `tests/messageBlock.test.tsx`

## Acceptance Criteria

- `**bold**` in assistant responses renders as bold text.
- `*` / `-` unordered lists render as list items.
- `1.` ordered lists render as numbered items.
- Plain paragraphs and line breaks remain readable.
- Existing assistant message tests still pass.

## Risks And Edge Cases

- Inline parsing must not interpret arbitrary HTML.
- List parsing should not collapse normal paragraphs unexpectedly.
- Styling must preserve existing chat-bubble spacing.

## Out Of Scope

- Full CommonMark support
- Code fences, tables, links, or inline HTML
- Rendering markdown in user bubbles

## Checklist

### Task 1: Red Tests For Markdown Display

**Files:**
- Modify: `tests/messageBlock.test.tsx`

- [x] Add a failing test showing `**核心发现**` renders as bold text instead of raw asterisks.
- [x] Add a failing test showing bullet and numbered markdown lines render as semantic lists.
- [x] Run: `npm test -- tests/messageBlock.test.tsx`

### Task 2: Minimal Safe Markdown Renderer

**Files:**
- Create: `src/renderer/src/renderAssistantMarkdown.tsx`
- Modify: `src/renderer/src/App.tsx`

- [x] Implement a minimal renderer for paragraphs, bold spans, unordered lists, and ordered lists.
- [x] Use the renderer in assistant message content display without changing thinking/tool-trace rendering.
- [x] Re-run: `npm test -- tests/messageBlock.test.tsx`

### Task 3: Styling And Verification

**Files:**
- Modify: `src/renderer/src/styles.css`
- Modify: `tests/messageBlock.test.tsx`

- [x] Add list and strong-text styling that fits the existing assistant bubble.
- [x] Run: `npm test -- tests/messageBlock.test.tsx tests/appRenderer.test.tsx`
- [x] Run: `npm run build`
