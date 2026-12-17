// Spec 151 T001: SectionTabs, a WAI-ARIA tablist of one page's sections.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SectionTabs } from "../src/components/ds/section-tabs";

afterEach(cleanup);

const TABS = [
  { id: "runs", label: "Runs", count: 2, content: <p>runs panel</p> },
  { id: "schedules", label: "Schedules", content: <p>schedules panel</p> },
  { id: "reports", label: "Reports", count: 0, content: <p>reports panel</p> },
];

function Harness({ onChange }: { onChange?: (id: string) => void }) {
  const [value, setValue] = useState("runs");
  return (
    <SectionTabs
      tabs={TABS}
      value={value}
      label="Sections"
      onValueChange={(id) => {
        onChange?.(id);
        setValue(id);
      }}
    />
  );
}

describe("SectionTabs", () => {
  it("is a labelled tablist whose tabs control labelled panels", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist", { name: "Sections" });
    const tabs = screen.getAllByRole("tab");
    expect(list).toBeTruthy();
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe(tabs[0]?.getAttribute("aria-controls"));
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);
    expect(screen.getByText("runs panel")).toBeTruthy();
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(
      screen.getByText("schedules panel").closest("[role=tabpanel]")?.hasAttribute("hidden"),
    ).toBe(true);
  });

  it("keeps only the selected tab in the tab order", () => {
    render(<Harness />);
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([0, -1, -1]);
  });

  it("shows a count only when it is above zero, with an accessible phrase", () => {
    render(<Harness />);
    expect(screen.getByRole("tab", { name: "Runs 2 need you" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Schedules" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Reports" })).toBeTruthy();
  });

  it("selects on click", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole("tab", { name: "Schedules" }));
    expect(onChange).toHaveBeenCalledWith("schedules");
    expect(screen.getByText("schedules panel")).toBeTruthy();
  });

  it("moves and selects with Left, Right, Home and End, wrapping at the ends", async () => {
    render(<Harness />);
    const tab = (n: string | RegExp) => screen.getByRole("tab", { name: n });
    tab(/Runs/).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tab("Schedules"));
    expect(tab("Schedules").getAttribute("aria-selected")).toBe("true");
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(tab("Reports"));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tab(/Runs/));
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(tab("Reports"));
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(tab(/Runs/));
    expect(tab(/Runs/).getAttribute("aria-selected")).toBe("true");
  });

  it("is uncontrolled with defaultValue, defaulting to the first tab", async () => {
    const { unmount } = render(<SectionTabs tabs={TABS} label="Sections" />);
    expect(screen.getByRole("tab", { name: /Runs/ }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(screen.getByRole("tab", { name: "Schedules" }));
    expect(screen.getByRole("tab", { name: "Schedules" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    unmount();
    render(<SectionTabs tabs={TABS} label="Sections" defaultValue="reports" />);
    expect(screen.getByRole("tab", { name: "Reports" }).getAttribute("aria-selected")).toBe("true");
  });

  it("hashSync selects from the hash and on hashchange, and replaces the hash on choose", async () => {
    window.history.replaceState(null, "", "#schedules");
    render(<SectionTabs tabs={TABS} label="Sections" hashSync />);
    expect(screen.getByRole("tab", { name: "Schedules" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    window.history.replaceState(null, "", "#reports");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await screen.findByRole("tab", { name: "Reports", selected: true });
    const len = window.history.length;
    await userEvent.click(screen.getByRole("tab", { name: /Runs/ }));
    expect(window.location.hash).toBe("#runs");
    expect(window.history.length).toBe(len);
    window.history.replaceState(null, "", "#");
  });

  it("names a count in its own words with countLabel, else says it needs you", () => {
    render(
      <SectionTabs
        tabs={[
          {
            id: "did",
            label: "What it did",
            count: 7,
            countLabel: "7 tool calls",
            content: <p>a</p>,
          },
          { id: "need", label: "Needs", count: 2, content: <p>b</p> },
        ]}
        label="Sections"
      />,
    );
    expect(screen.getByRole("tab", { name: /What it did/ }).textContent).toContain("7 tool calls");
    expect(screen.getByRole("tab", { name: /What it did/ }).textContent).not.toContain("need you");
    expect(screen.getByRole("tab", { name: /Needs/ }).textContent).toContain("2 need you");
  });
});
