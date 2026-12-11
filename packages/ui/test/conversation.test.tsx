import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Conversation } from "../src/components/ai/conversation";

/** happy-dom does no layout: give the scroll area the geometry a browser would. */
function geometry(el: HTMLElement, g: { scrollHeight: number; clientHeight: number }) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => g.scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => g.clientHeight });
}

let resize: (() => void) | null = null;
class FakeObserver {
  constructor(cb: () => void) {
    resize = cb;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("Conversation", () => {
  it("names its scroll area and makes it reachable by keyboard", () => {
    render(<Conversation label="Answers">x</Conversation>);
    const area = screen.getByRole("region", { name: "Answers" });
    expect(area.getAttribute("tabindex")).toBe("0");
    // The answer container is not a live region (spec 029 FR-008).
    expect(area.getAttribute("aria-live")).toBeNull();
  });

  it("follows growing content only while the reader is at the bottom, and offers a way back", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const g = { scrollHeight: 1000, clientHeight: 400 };
    const { container } = render(<Conversation label="Answers">content</Conversation>);
    vi.unstubAllGlobals();
    const area = container.querySelector<HTMLElement>("[data-slot=conversation-scroll]");
    if (!area) throw new Error("no scroll area");
    geometry(area, g);
    expect(screen.queryByRole("button", { name: "Scroll to latest" })).toBeNull();

    // At the bottom: growth follows.
    area.scrollTop = 600;
    fireEvent.scroll(area);
    g.scrollHeight = 1200;
    act(() => resize?.());
    expect(area.scrollTop).toBe(1200);

    // The reader scrolls up: growth no longer moves the view, and the button appears.
    area.scrollTop = 100;
    fireEvent.scroll(area);
    g.scrollHeight = 1500;
    act(() => resize?.());
    expect(area.scrollTop).toBe(100);
    const button = screen.getByRole("button", { name: "Scroll to latest" });

    // The button returns to the bottom, follows again and goes away.
    fireEvent.click(button);
    expect(area.scrollTop).toBe(1500);
    expect(screen.queryByRole("button", { name: "Scroll to latest" })).toBeNull();
    g.scrollHeight = 1600;
    act(() => resize?.());
    expect(area.scrollTop).toBe(1600);
  });
});
