import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThemeToggle } from "../app/shell";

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

describe("theme toggle", () => {
  it("cycles system, light, dark and persists each explicit choice", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle initial="system" />);
    const button = screen.getByTestId("theme-toggle");
    expect(button.getAttribute("aria-label")).toBe("Theme: system. Switch to light.");

    await user.click(button);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(localStorage.getItem("ip-theme")).toBe("light");

    await user.click(button);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("ip-theme")).toBe("dark");
    expect(document.cookie).toContain("ip-theme=dark");

    await user.click(button);
    expect(button.getAttribute("aria-label")).toBe("Theme: system. Switch to light.");
    expect(localStorage.getItem("ip-theme")).toBeNull();
  });
});
