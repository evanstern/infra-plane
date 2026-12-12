// Spec 046 T014: "Explain <name>" hands the assistant a question with the entity as context.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const askText = vi.fn();
let assistant: { askText: typeof askText; askScreen: boolean } | null = null;

vi.mock("../app/components/assistant/assistant-provider", () => ({
  useOptionalAssistant: () => assistant,
}));

import { ExplainButton } from "../app/components/explain-button";
import { explainPrompt } from "../app/lib/explain";

afterEach(() => {
  cleanup();
  askText.mockReset();
  assistant = null;
});

describe("ExplainButton", () => {
  it("asks the assistant the entity's question, with the button as the opener", async () => {
    assistant = { askText, askScreen: false };
    render(<ExplainButton kind="service" name="shop" />);
    const button = screen.getByRole("button", { name: "Explain shop" });
    await userEvent.click(button);
    expect(askText).toHaveBeenCalledWith(explainPrompt("service", "shop"), button);
  });

  it("is absent outside the assistant and on the Ask screen", () => {
    render(<ExplainButton kind="stack" name="demo-shop" />);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    assistant = { askText, askScreen: true };
    render(<ExplainButton kind="VM" name="vm-example-01" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("names the entity in each kind's prompt", () => {
    for (const kind of ["service", "stack", "VM"] as const) {
      expect(explainPrompt(kind, "x-1")).toContain("x-1");
    }
  });
});
