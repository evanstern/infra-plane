// Spec 151 T001: SectionTabs, a WAI-ARIA tablist of one page's sections.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SectionTabs } from "../src/components/ds/section-tabs";

afterEach(cleanup);

const TABS = [
  { id: "runs", label: "Runs", count: 2 },
  { id: "schedules", label: "Schedules" },
  { id: "reports", label: "Reports", count: 0 },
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
      panels={{
        runs: <p>runs panel</p>,
        schedules: <p>schedules panel</p>,
        reports: <p>reports panel</p>,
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

  it("renders panels from a render prop too", () => {
    render(
      <SectionTabs tabs={TABS} value="reports" label="Sections" onValueChange={() => {}}>
        {(id) => <p>panel {id}</p>}
      </SectionTabs>,
    );
    expect(screen.getByText("panel reports")).toBeTruthy();
  });
});
