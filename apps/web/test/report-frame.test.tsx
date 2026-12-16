// Spec 158: the report frame, the sentence, the folded sources line and Needs you / All.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { ReportFrame } from "../app/components/reports/report-frame";

const NOW = Date.parse("2026-12-09T12:02:00Z");
const sources = [
  { name: "alpha", reachable: true, lastReadAt: "2026-12-09T12:00:00Z" },
  { name: "beta", reachable: true, lastReadAt: "2026-12-09T12:00:00Z" },
];

function Where() {
  return <p data-testid="where">{useLocation().search}</p>;
}

function frame(over: { needsCount?: number; sources?: typeof sources; entry?: string } = {}) {
  const needsCount = over.needsCount ?? 1;
  return render(
    <MemoryRouter initialEntries={[over.entry ?? "/r"]}>
      <ReportFrame
        title="Things"
        sentence="1 of 2 things are fine. 1 needs you."
        readAt="2026-12-09T12:00:00Z"
        sources={over.sources ?? sources}
        nowMs={NOW}
        needsCount={needsCount}
        allCount={2}
        needs={<p>needs rows</p>}
        all={<p>all rows</p>}
        emptyAll="No things."
      />
      <Where />
    </MemoryRouter>,
  );
}

describe("ReportFrame", () => {
  it("shows the sentence and folds the sources to one line", () => {
    frame();
    expect(screen.getByTestId("report-sentence").textContent).toContain("1 needs you.");
    expect(screen.getByText("Read 2m ago from 2 sources")).toBeTruthy();
  });

  it("opens on Needs you and moves to All through ?tab=all", async () => {
    frame();
    expect(screen.getByRole("tab", { name: /Needs you/ }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(screen.getByText("needs rows")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: /All/ }));
    expect(screen.getByText("all rows")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("?tab=all");
    await userEvent.click(screen.getByRole("tab", { name: /Needs you/ }));
    expect(screen.getByTestId("where").textContent).toBe("");
  });

  it("opens on All, and says so on Needs you, when nothing needs the operator", async () => {
    frame({ needsCount: 0 });
    expect(screen.getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(screen.getByRole("tab", { name: /Needs you/ }));
    expect(screen.getByText("Nothing needs you.")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("?tab=needs");
  });

  it("says its own words on the sources line when the report has no sources", () => {
    render(
      <MemoryRouter>
        <ReportFrame
          title="Things"
          sentence="s"
          readAt={null}
          sources={[]}
          nowMs={NOW}
          needsCount={0}
          allCount={0}
          needs={null}
          all={null}
          emptyAll="No things."
          noSourcesText="Newest collection 2m ago"
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Newest collection 2m ago")).toBeTruthy();
  });

  it("keeps the tab from the address", () => {
    frame({ entry: "/r?tab=all" });
    expect(screen.getByText("all rows")).toBeTruthy();
  });

  it("names a source that is down in an alert", () => {
    frame({
      sources: [{ name: "beta", reachable: false, lastReadAt: "2026-12-09T11:30:00Z" }],
    });
    expect(screen.getByRole("alert").textContent).toContain("Source beta is unreachable");
  });
});
