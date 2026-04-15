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

  it("renders bold markdown in assistant answers instead of raw asterisks", () => {
    const message: Message = {
      id: "assistant-3",
      role: "assistant",
      content: "贵州茅台的财务和基本面分析如下：\n\n**核心发现：**\n\n**基本面稳健，但存在估值风险。**",
      createdAt: "2026-04-15T10:00:00.000Z"
    };

    const { container } = render(<MessageBlock message={message} t={(key) => key} />);

    expect(screen.queryByText(/\*\*核心发现：\*\*/)).not.toBeInTheDocument();
    expect(screen.getByText("核心发现：").tagName.toLowerCase()).toBe("strong");
    expect(container.querySelector("strong")).not.toBeNull();
  });

  it("renders markdown bullet and ordered lists as semantic lists", () => {
    const message: Message = {
      id: "assistant-4",
      role: "assistant",
      content: "详细分析：\n\n* 现金流健康\n* 盈利能力强\n\n1. 品牌优势明显\n2. 估值需要观察",
      createdAt: "2026-04-15T10:00:00.000Z"
    };

    render(<MessageBlock message={message} t={(key) => key} />);

    expect(screen.getByText("详细分析：")).toBeInTheDocument();
    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByText(/\* 现金流健康/)).not.toBeInTheDocument();
  });
});
