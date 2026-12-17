import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LogStream, lineText } from "../src/components/ds/log-stream";
import { TimeFormatContext } from "../src/lib/format";

const many = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ text: `line ${i} for demo-vm` }));

describe("LogStream", () => {
  it("shows an empty message and an accessible log region when there are no lines", () => {
    render(<LogStream lines={[]} running />);
    expect(screen.getByRole("log", { name: "Task log" })).toBeTruthy();
    expect(screen.getByText("Waiting for output...")).toBeTruthy();
  });

  it("numbers lines from 1 and keeps the step prefix", () => {
    render(
      <LogStream
        lines={[
          { step: 0, n: 0, text: "starting" },
          { step: 1, n: 0, text: "rolling back" },
        ]}
      />,
    );
    const rows = document.querySelectorAll("[data-slot=log-line]");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toBe("1[step 1] starting");
    expect(rows[1]?.textContent).toBe("2[step 2] rolling back");
  });

  it("shows a timestamp column only when lines carry a time", () => {
    const { rerender } = render(<LogStream lines={[{ text: "a" }]} />);
    expect(document.querySelector("[data-slot=log-line]")?.className).not.toContain("76px");
    rerender(<LogStream lines={[{ text: "a", at: "2026-12-09T12:00:00Z" }]} />);
    expect(document.querySelector("[data-slot=log-line]")?.className).toContain("76px");
  });

  it("shows the time as fixed-width HH:mm:ss, with the full ISO in a time element and title", () => {
    render(
      <LogStream
        lines={[{ text: "a", at: "2026-12-09T12:03:04Z" }]}
        // pinned so the assertion does not depend on the machine's zone
      />,
      {
        wrapper: ({ children }) => (
          <TimeFormatContext.Provider value={{ locale: "en-US", timeZone: "UTC" }}>
            {children}
          </TimeFormatContext.Provider>
        ),
      },
    );
    const cell = document.querySelector("[data-slot=log-time]");
    expect(cell?.textContent).toBe("12:03:04");
    expect(cell?.getAttribute("title")).toBe("2026-12-09T12:03:04Z");
    expect(cell?.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-09T12:03:04Z");
    expect(cell?.className).toContain("tabular-nums");
    expect(cell?.className).toContain("mono");
  });

  it("keeps the number, time and text columns fixed and narrow so they cannot overlap", () => {
    render(<LogStream lines={[{ text: "a", at: "2026-12-09T12:03:04Z" }]} />);
    const row = document.querySelector("[data-slot=log-line]");
    expect(row?.className).toContain("grid-cols-[44px_76px_minmax(0,1fr)]");
    expect(row?.querySelector("[data-slot=log-time]")?.className).toContain("whitespace-nowrap");
  });

  it("renders only a window of thousands of lines", () => {
    render(<LogStream lines={many(5000)} />);
    const rendered = document.querySelectorAll("[data-slot=log-line]").length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(120);
    expect(screen.getByText("5000 lines")).toBeTruthy();
  });

  it("draws no bar with the tail indicator: it has no number behind it", () => {
    render(<LogStream lines={many(3)} running />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(document.querySelector("[data-slot=log-tail] .animate-pulse")).toBeNull();
  });

  it("shows a tail indicator while running and an end marker when done", () => {
    const { rerender } = render(<LogStream lines={many(3)} running />);
    expect(screen.getByText("following tail")).toBeTruthy();
    rerender(<LogStream lines={many(3)} />);
    expect(screen.getByText("end of log")).toBeTruthy();
  });

  it("pauses following when the operator scrolls up, and resumes on Jump to tail", () => {
    render(<LogStream lines={many(200)} running />);
    const log = screen.getByRole("log");
    const root = document.querySelector("[data-slot=log-stream]");
    expect(root?.getAttribute("data-following")).toBe("true");

    Object.defineProperties(log, {
      scrollHeight: { value: 4000, configurable: true },
      clientHeight: { value: 320, configurable: true },
      scrollTop: { value: 100, configurable: true, writable: true },
    });
    fireEvent.scroll(log);
    expect(root?.getAttribute("data-following")).toBe("false");
    expect(screen.getByText("paused")).toBeTruthy();

    act(() => screen.getByRole("button", { name: /Jump to tail/ }).click());
    expect(root?.getAttribute("data-following")).toBe("true");
  });

  it("copies every line, not only the visible window", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const lines = many(500);
    render(<LogStream lines={lines} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0]?.[0]).toBe(lines.map(lineText).join("\n"));
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("sets the log in the mono utility", () => {
    render(<LogStream lines={many(1)} />);
    expect(screen.getByRole("log").className).toContain("mono");
  });
});
