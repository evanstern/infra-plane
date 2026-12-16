import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { SectionTabs } from "../src/components/ds/section-tabs";

afterEach(cleanup);

const TABS = [
  { id: "steps", label: "Steps", count: 4 },
  { id: "about", label: "About this runbook" },
  { id: "runs", label: "Earlier runs", count: 3 },
];

function Harness() {
  const [value, setValue] = useState("steps");
  return (
    <SectionTabs
      tabs={TABS}
      value={value}
      onValueChange={setValue}
      label="Runbook detail"
      panels={{ steps: <p>The steps</p>, about: <p>About text</p>, runs: <p>The runs</p> }}
    />
  );
}

describe("SectionTabs", () => {
  it("is a tablist with a selected tab, its panel and a count", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist", { name: "Runbook detail" });
    expect(list).toBeTruthy();
    const steps = screen.getByRole("tab", { name: /Steps/ });
    expect(steps.getAttribute("aria-selected")).toBe("true");
    expect(steps.textContent).toContain("4");
    const panel = screen.getByRole("tabpanel", { name: /Steps/ });
    expect(panel.getAttribute("id")).toBe(steps.getAttribute("aria-controls"));
    expect(panel.textContent).toContain("The steps");
    expect(screen.queryByRole("tabpanel", { name: /Earlier runs/ })).toBeNull();
  });

  it("keeps only the selected tab in the tab order", () => {
    render(<Harness />);
    expect(screen.getByRole("tab", { name: /Steps/ }).getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("tab", { name: /About/ }).getAttribute("tabindex")).toBe("-1");
  });

  it("switches on click", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("tab", { name: /About/ }));
    expect(screen.getByRole("tab", { name: /About/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel", { name: /About/ }).textContent).toContain("About text");
  });

  it("moves with Left, Right, Home and End", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole("tab", { name: /Steps/ }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /About/ }));
    expect(screen.getByRole("tab", { name: /About/ }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Earlier runs/ }));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Steps/ }));
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Earlier runs/ }));
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Steps/ }));
  });
});
