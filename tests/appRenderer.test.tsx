import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "@renderer/App";

describe("App renderer", () => {
  it("renders the bilingual-capable onboarding shell with local model status", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("把私密智能留在你的 Mac 上")).toBeInTheDocument();
    });
    expect(screen.getAllByText(/gemma4:e2b/).length).toBeGreaterThan(0);
    expect(screen.getByText("开始使用")).toBeInTheDocument();
  });
});
