// Spec 033, T005: the Assistant button and its shortcut (SPEC 11.1, D8, D9).
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { AssistantButton } from "../app/components/assistant/assistant-button";
import { go, setup, stubWidth } from "./assistant-harness";

beforeEach(() => stubWidth(1440));

const panel = () => screen.queryByRole("complementary", { name: "Assistant" });
const prompt = () => screen.getByLabelText("Ask the assistant");

describe("AssistantButton", () => {
  it("renders nothing outside the shell's provider", () => {
    const { container } = render(
      <MemoryRouter>
        <AssistantButton />
      </MemoryRouter>,
    );
    expect(container.textContent).toBe("");
  });

  it("opens the panel with focus in the prompt field, and closes it with focus back on the button", async () => {
    setup("/estate");
    const button = screen.getByRole("button", { name: /Assistant/ });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(panel()).toBeNull();

    await userEvent.click(button);
    expect(panel()).not.toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(prompt());

    await userEvent.click(button);
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("toggles with Ctrl+J and Cmd+J", async () => {
    setup("/estate");
    await act(async () => {
      fireEvent.keyDown(window, { key: "j", ctrlKey: true });
    });
    expect(panel()).not.toBeNull();
    expect(document.activeElement).toBe(prompt());
    await act(async () => {
      fireEvent.keyDown(window, { key: "j", metaKey: true });
    });
    expect(panel()).toBeNull();
  });

  it("returns focus to the control that held it when the shortcut opened the panel", async () => {
    setup("/estate");
    const link = document.createElement("button");
    document.body.append(link);
    link.focus();
    await act(async () => {
      fireEvent.keyDown(window, { key: "J", ctrlKey: true });
    });
    expect(panel()).not.toBeNull();
    await act(async () => {
      fireEvent.keyDown(window, { key: "j", ctrlKey: true });
    });
    expect(document.activeElement).toBe(link);
    link.remove();
  });

  it("is disabled on the Ask screen, says why, and the shortcut does nothing", async () => {
    const { router } = setup("/ask");
    const button = screen.getByRole("button", { name: /Assistant/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const describedBy = button.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe(
      "The conversation is open full size here",
    );
    await act(async () => {
      fireEvent.keyDown(window, { key: "j", ctrlKey: true });
    });
    expect(panel()).toBeNull();

    await go(router, "/estate");
    expect((screen.getByRole("button", { name: /Assistant/ }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});
