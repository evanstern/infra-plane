// Spec 045 T015: the Health report page. api is not touched: the route's loaderData is handed in.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { SIGNED_OUT } from "../app/lib/api";
import HealthReport from "../app/routes/estate.reports.health";
import { check, DOWN, EMPTY_REPORT, report, SILENT, UP_VM } from "./health-fixtures";

afterEach(cleanup);

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = HealthReport as unknown as Loose;

function renderPage(loaderData: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "estate/reports/health", element: <Page loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: ["/estate/reports/health"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Health report", () => {
  it("shows the Checks section by entity, with the Check family pills and the worst first", async () => {
    renderPage(report());
    await screen.findByRole("heading", { name: "Health", level: 1 });
    const checks = screen.getByRole("region", { name: "Checks" });
    const pills = Array.from(checks.querySelectorAll('[data-slot="status-badge"]'));
    expect(pills.every((p) => p.getAttribute("data-family") === "Check")).toBe(true);
    expect(pills.map((p) => p.getAttribute("data-state"))).toEqual([
      "down",
      "flapping",
      "silent",
      "up",
      "up",
    ]);
    // Entity headings link where the entity has a page.
    expect(within(checks).getByRole("link", { name: "VM 9001" }).getAttribute("href")).toBe(
      "/estate/vms/9001",
    );
    expect(within(checks).getByText("Cannot be placed")).toBeTruthy();
    // A check's row carries its name, source and last message.
    const row = within(checks).getByRole("row", { name: /cache/ });
    expect(row.textContent).toContain("demo-checks");
    expect(row.textContent).toContain("connection refused");
    expect(row.textContent).toContain("ago");
  });

  it("anchors each check by its id so the Inbox can open it", async () => {
    renderPage(report());
    await screen.findByRole("heading", { name: "Health", level: 1 });
    expect(document.getElementById(SILENT.id)).toBeTruthy();
  });

  it("lists findings under 'Checks that need attention', one sentence each", async () => {
    renderPage(report());
    const section = await screen.findByRole("region", { name: "Checks that need attention" });
    expect(within(section).getByText("Disk use is 91% on demo-web.")).toBeTruthy();
    expect(within(section).getByText("No result since 11:15.")).toBeTruthy();
    expect(within(section).getByText("Critical")).toBeTruthy();
    expect(within(section).getByText("Disk pressure")).toBeTruthy();
    // A finding about a check links to it in the report.
    expect(
      within(section)
        .getAllByRole("link")
        .some((a) => a.getAttribute("href") === "/estate/reports/health#demo-checks%3Ascratch"),
    ).toBe(true);
  });

  it("filters the checks by state and by source", async () => {
    const user = userEvent.setup();
    const other = check({ id: "other:x", source: "other", name: "xcheck", entity: "vm:9002" });
    renderPage(report({ checks: [DOWN, UP_VM, other] }));
    const checks = await screen.findByRole("region", { name: "Checks" });
    await user.selectOptions(screen.getByLabelText("State"), "down");
    expect(within(checks).queryByText("ssh")).toBeNull();
    expect(within(checks).getByText("cache")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("State"), "");
    await user.selectOptions(screen.getByLabelText("Source"), "other");
    expect(within(checks).getByText("xcheck")).toBeTruthy();
    expect(within(checks).queryByText("cache")).toBeNull();
  });

  it("names the sources with their read times and flags an unreachable one", async () => {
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
    expect(line.textContent).toContain("demo-checks");
    expect(line.textContent).toContain("demo-metrics");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("demo-metrics");
    expect(alert.textContent).toContain("last good read");
  });

  it("says nothing is monitored when there are no sources", async () => {
    renderPage(EMPTY_REPORT);
    await screen.findByRole("heading", { name: "Health", level: 1 });
    expect(screen.getByText(/Nothing is monitored/)).toBeTruthy();
  });

  it("says when there is nothing to attend to", async () => {
    renderPage(report({ findings: [], checks: [UP_VM] }));
    const section = await screen.findByRole("region", { name: "Checks that need attention" });
    expect(within(section).getByText(/Nothing needs attention/)).toBeTruthy();
  });

  it("shows the sign-in card when signed out", async () => {
    renderPage(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });

  it("shows a host's metrics as numbers", async () => {
    renderPage(report());
    const metrics = await screen.findByRole("region", { name: "Hosts" });
    expect(within(metrics).getByText("demo-web")).toBeTruthy();
    expect(within(metrics).getByText("91%")).toBeTruthy();
  });
});
