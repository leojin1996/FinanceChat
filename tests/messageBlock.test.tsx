import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MessageBlock } from "@renderer/App";
import type { Message } from "@shared/types";

describe("MessageBlock", () => {
  it("renders assistant thinking separately from the final answer", () => {
    const message: Message = {
      id: "assistant-1",
      role: "assistant",
      content: "先看一下账户情况。",
      thinking: "正在整理上下文与步骤。",
      createdAt: "2026-04-14T10:00:00.000Z"
    };

    const { container } = render(<MessageBlock message={message} t={(key) => key} />);

    expect(screen.getByText("正在整理上下文与步骤。").closest(".assistant-thinking")).not.toBeNull();
    expect(screen.getByText("先看一下账户情况。")).toBeInTheDocument();
    expect(container.querySelector(".assistant-thinking")).not.toBeNull();
  });

  it("renders debug-friendly tool trace entries for assistant messages", () => {
    const message: Message = {
      id: "assistant-2",
      role: "assistant",
      content: "北京现在 15.1C。",
      createdAt: "2026-04-14T10:00:00.000Z",
      toolTrace: [
        {
          id: "trace-1",
          step: "model_tool_call_requested",
          toolName: "weather.get_weather",
          round: 1,
          argumentsJson: '{"locationQuery":"Beijing"}',
          createdAt: "2026-04-14T10:00:01.000Z"
        },
        {
          id: "trace-2",
          step: "tool_call_succeeded",
          toolName: "weather.get_weather",
          round: 1,
          resultJson: '{"ok":true}',
          summary: "Beijing: 15.1C",
          createdAt: "2026-04-14T10:00:02.000Z"
        }
      ]
    };

    render(<MessageBlock message={message} t={(key) => key} />);

    expect(screen.getAllByText(/weather.get_weather/).length).toBeGreaterThan(0);
    expect(screen.getByText(/"locationQuery":"Beijing"/)).toBeInTheDocument();
    expect(screen.getByText(/Beijing: 15.1C/)).toBeInTheDocument();
  });
});
