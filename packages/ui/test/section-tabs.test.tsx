import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SectionTabs } from "../src/components/ds/section-tabs";

const tabs = [
  { id: "steps", label: "Steps", count: 3, content: <p>the steps</p> },
  { id: "checks", label: "Checks", content: <p>the checks</p> },
  { id: "history", label: "History", content: <p>the history</p> },
];

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("SectionTabs", () => {
  it("selects the first tab, shows one panel and the count beside the label", () => {
    render(<SectionTabs tabs={tabs} label="Plan detail" />);
    expect(screen.getByRole("tab", { name: /^Steps/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Steps 3" })).toBeTruthy();
    expect(screen.getByRole("tabpanel").textContent).toBe("the steps");
    expect(screen.queryByText("the checks")).toBeNull();
  });

  it("moves with the arrow keys, Home and End, and keeps one tab in the tab order", async () => {
    render(<SectionTabs tabs={tabs} label="Plan detail" />);
    screen.getByRole("tab", { name: /^Steps/ }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Checks" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Checks" }));
    expect(screen.getByRole("tab", { name: "History" }).getAttribute("tabindex")).toBe("-1");
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("tabpanel").textContent).toBe("the history");
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tabpanel").textContent).toBe("the steps");
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tabpanel").textContent).toBe("the history");
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("tabpanel").textContent).toBe("the steps");
  });

  it("reports the choice and honours a controlled value", async () => {
    const onValueChange = vi.fn();
    render(
      <SectionTabs tabs={tabs} label="Plan detail" value="checks" onValueChange={onValueChange} />,
    );
    expect(screen.getByRole("tabpanel").textContent).toBe("the checks");
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("history");
    expect(screen.getByRole("tabpanel").textContent).toBe("the checks");
  });

  describe("with hashSync", () => {
    it("opens the tab the URL hash names", () => {
      window.history.replaceState(null, "", "/#history");
      render(<SectionTabs tabs={tabs} label="Plan detail" hashSync />);
      expect(screen.getByRole("tabpanel").textContent).toBe("the history");
    });

    it("ignores a hash that names no tab, and writes the choice to the hash", async () => {
      window.history.replaceState(null, "", "/#nothing");
      render(<SectionTabs tabs={tabs} label="Plan detail" hashSync />);
      expect(screen.getByRole("tabpanel").textContent).toBe("the steps");
      await userEvent.click(screen.getByRole("tab", { name: "Checks" }));
      expect(window.location.hash).toBe("#checks");
    });

    it("follows a later hash change", async () => {
      render(<SectionTabs tabs={tabs} label="Plan detail" hashSync />);
      act(() => {
        window.location.hash = "#checks";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      await waitFor(() => expect(screen.getByRole("tabpanel").textContent).toBe("the checks"));
    });

    it("leaves the hash alone without hashSync", async () => {
      render(<SectionTabs tabs={tabs} label="Plan detail" />);
      await userEvent.click(screen.getByRole("tab", { name: "Checks" }));
      expect(window.location.hash).toBe("");
    });
  });
});
