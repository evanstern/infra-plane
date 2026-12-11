// Spec 032, T006: the Settings page holds the theme choice.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssistantModeSetting, ThemeChoiceSetting } from "../app/routes/settings";

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});
afterEach(cleanup);

describe("settings theme choice", () => {
  it("starts on the stored choice and applies and persists a new one", async () => {
    const user = userEvent.setup();
    render(<ThemeChoiceSetting initial="light" />);
    expect((screen.getByRole("radio", { name: "Light" }) as HTMLInputElement).checked).toBe(true);

    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("ip-theme")).toBe("dark");
    expect((screen.getByRole("radio", { name: "Dark" }) as HTMLInputElement).checked).toBe(true);
  });
});

describe("settings assistant mode choice", () => {
  it("starts on the stored mode and persists a new one, in storage and the cookie", async () => {
    const user = userEvent.setup();
    render(<AssistantModeSetting initial="docked" />);
    expect((screen.getByRole("radio", { name: "Docked" }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Overlay" }));
    expect(localStorage.getItem("ip-assistant-mode")).toBe("overlay");
    expect(document.cookie).toContain("ip-assistant-mode=overlay");
    expect((screen.getByRole("radio", { name: "Overlay" }) as HTMLInputElement).checked).toBe(true);
  });
});
