// Spec 045 T015: the Health report page. api is not touched: the route's loaderData is handed in.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { SIGNED_OUT } from "../app/lib/api";
import HealthReport from "../app/routes/estate.reports.health";
import { DOWN, EMPTY_REPORT, report, SILENT, UP_VM } from "./health-fixtures";

afterEach(cleanup);

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = HealthReport as unknown as Loose;

function renderPage(loaderData: unknown, entry = "/estate/reports/health") {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "estate/reports/health", element: <Page loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Health report", () => {
  it("opens on Needs you with the sentence, and says what is wrong with each check in words", async () => {
    renderPage(report());
    await screen.findByRole("heading", { name: "Health", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "2 of 5 checks are up. 4 need you.",
    );
    expect(screen.getByRole("tab", { name: /Needs you/ }).getAttribute("aria-selected")).toBe(
      "true",
    );
    const row = document.querySelector(`[data-subject="${DOWN.id}"]`) as HTMLElement;
    expect(row.textContent).toContain("cache");
    expect(row.textContent).toMatch(/Down for .+\. connection refused\./);
    // A row opens the entity's Health tab.
    expect(row.getAttribute("href")).toBe("/estate/stacks/docker-example-01%2Fcache/health");
  });

  it("joins a finding about a check to that check's row and lists the others as rows", async () => {
    renderPage(report());
    await screen.findByRole("heading", { name: "Health", level: 1 });
    const silent = document.querySelector(`[data-subject="${SILENT.id}"]`) as HTMLElement;
    expect(silent.textContent).toContain("No result for");
    expect(silent.textContent).toContain("Never runs: No result since 11:15.");
    const disk = document.querySelector(
      '[data-subject="disk-pressure:demo-metrics:demo-web"]',
    ) as HTMLElement;
    expect(disk.textContent).toContain("Disk pressure: Disk use is 91% on demo-web.");
    expect(disk.getAttribute("href")).toBe("/estate/vms/9001/health");
  });

  it("lists every check under All, each with its state, anchored by its id", async () => {
    const user = userEvent.setup();
    renderPage(report());
    await screen.findByRole("heading", { name: "Health", level: 1 });
    await user.click(screen.getByRole("tab", { name: /All/ }));
    // The All tab renders after the ?tab= navigation settles.
    await waitFor(() =>
      expect(document.querySelectorAll('[data-slot="report-row"]').length).toBe(5),
    );
    expect(document.getElementById(SILENT.id)).toBeTruthy();
    const row = document.querySelector(`[data-subject="${UP_VM.id}"]`) as HTMLElement;
    expect(row.getAttribute("href")).toBe("/estate/vms/9001/health");
    expect(row.querySelector('[data-slot="status-badge"]')?.getAttribute("data-state")).toBe("up");
    // The host metrics sit under All.
    const metrics = screen.getByRole("region", { name: "Hosts" });
    expect(within(metrics).getByText("demo-web")).toBeTruthy();
    expect(within(metrics).getByText("91%")).toBeTruthy();
  });

  it("opens on All, and says nothing needs you, when every check is up", async () => {
    renderPage(report({ checks: [UP_VM], findings: [] }));
    await screen.findByRole("heading", { name: "Health", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "1 of 1 check is up. Nothing needs you.",
    );
    expect(screen.getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(screen.getByRole("tab", { name: /Needs you/ }));
    expect(await screen.findByText("Nothing needs you.")).toBeTruthy();
  });

  it("folds the sources to one line and flags an unreachable one", async () => {
    renderPage(
      report({
        sources: [
          {
            name: "demo-checks",
            kind: "fake",
            reachable: true,
            readAt: "2026-12-11T11:59:30Z",
            error: null,
          },
          {
            name: "demo-metrics",
            kind: "fake",
            reachable: false,
            readAt: "2026-12-11T11:00:00Z",
            error: "timeout",
          },
        ],
      }),
    );
    const line = await screen.findByTestId("health-sources");
    expect(line.textContent).toContain("from 2 sources");
    // The per-source detail is in the folded part of the line.
    expect(line.textContent).toContain("demo-checks");
    expect(line.textContent).toContain("demo-metrics");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("demo-metrics");
    expect(alert.textContent).toContain("last read");
  });

  it("says nothing is monitored when there are no sources", async () => {
    renderPage(EMPTY_REPORT);
    await screen.findByRole("heading", { name: "Health", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe("Nothing is monitored.");
    expect(screen.getByText(/Nothing is monitored. Add a health source/)).toBeTruthy();
  });

  it("shows the sign-in card when signed out", async () => {
    renderPage(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });
});
