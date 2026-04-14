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
});
