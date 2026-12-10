import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Message, MessageContent } from "../src/components/ai/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "../src/components/ai/prompt-input";

describe("PromptInput", () => {
  function setup(onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())) {
    render(
      <PromptInput onSubmit={onSubmit}>
        <label htmlFor="q">Question</label>
        <PromptInputTextarea id="q" maxLength={20} />
        <PromptInputFooter>
          <PromptInputSubmit>Ask</PromptInputSubmit>
        </PromptInputFooter>
      </PromptInput>,
    );
    return onSubmit;
  }

  it("submits with Ctrl+Enter and with Cmd+Enter, not with plain Enter", async () => {
    const onSubmit = setup();
    await userEvent.type(screen.getByLabelText("Question"), "hello");
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("names the submit button by its text and keeps the length limit", () => {
    setup();
    expect(screen.getByRole("button", { name: "Ask" }).getAttribute("type")).toBe("submit");
    expect(screen.getByLabelText("Question").getAttribute("maxlength")).toBe("20");
  });
});

describe("Message", () => {
  it("carries its speaker on the wrapper", () => {
    const { container } = render(
      <Message from="assistant">
        <MessageContent>Hi</MessageContent>
      </Message>,
    );
    expect(container.querySelector("[data-slot=message]")?.getAttribute("data-role")).toBe(
      "assistant",
    );
    expect(container.querySelector("[data-slot=message-content]")?.textContent).toBe("Hi");
  });
});
