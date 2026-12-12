// Spec 046 T012: the Estate page with and without a catalog.
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EstatePage, { HydrateFallback } from "../app/routes/estate";
import { COVERAGE } from "./coverage-fixtures";

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = EstatePage as unknown as Loose;

class FakeEventSource {
  addEventListener() {}
  close() {}
}

beforeEach(() => vi.stubGlobal("EventSource", FakeEventSource));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const inventory = {
  nodes: [{ id: "node-example-01", name: "node-example-01", status: "online" }],
  vms: [
    {
      node: "node-example-01",
      vmid: 9001,
      name: "vm-example-01",
      status: "running",
      lock: null,
      cpu: { used: 0.1, count: 2 },
      memory: { used: 1, max: 2 },
      disk: { used: null, max: 2 },
      uptimeSec: 60,
      observedAt: "2026-12-11T10:00:00Z",
    },
  ],
  confirmedAt: "2026-12-11T10:00:00Z",
  stale: false,
  canBackUp: false,
};

const catalog = { entries: [], unreadable: [], readAt: null, unreachable: null };

function renderPage(data: Record<string, unknown>) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "estate", element: <Page loaderData={{ ...inventory, ...data }} /> }],
      },
    ],
    { initialEntries: ["/estate"] },
  );
  render(<RouterProvider router={router} />);
}

describe("Estate map link (spec 055)", () => {
  it("links to the dependency map", async () => {
    renderPage({ coverage: COVERAGE, catalog: { ...catalog, entries: [{}] } });
    await screen.findByRole("table", { name: "Service coverage" });
    expect(screen.getByRole("link", { name: "Dependency map" }).getAttribute("href")).toBe(
      "/estate/map",
    );
  });
});

describe("Estate with a catalog", () => {
  it("shows the matrix above the node and VM list, with Add a service", async () => {
    renderPage({ coverage: COVERAGE, catalog: { ...catalog, entries: [{}] } });
    await screen.findByRole("table", { name: "Service coverage" });
    expect(screen.getByRole("link", { name: "Add a service" }).getAttribute("href")).toBe(
      "/estate/services/new",
    );
    expect(screen.getByRole("link", { name: "node-example-01" })).toBeTruthy();
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings.indexOf("Services")).toBeLessThan(headings.indexOf("Nodes and VMs"));
  });

  it("names entries that could not be read, and an unreachable catalog with its last read", async () => {
    renderPage({
      coverage: COVERAGE,
      catalog: {
        entries: [{}],
        unreadable: [{ sourceId: "entry-9", reason: "block is not valid JSON" }],
        readAt: "2026-12-11T09:00:00.000Z",
        unreachable: "timed out",
      },
    });
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("could not be read");
    expect(notice.textContent).toContain("timed out");
    const unreadable = screen.getByRole("list", { name: "Unreadable catalog entries" });
    expect(
      within(unreadable)
        .getByText(/entry-9/)
        .closest("li")?.textContent,
    ).toContain("block is not valid JSON");
  });
});

describe("Estate without a catalog", () => {
  it("keeps the node and VM list and offers Add a service, with no matrix", async () => {
    renderPage({ coverage: { columns: [], rows: [], sources: [] }, catalog });
    await screen.findByRole("link", { name: "node-example-01" });
    expect(screen.queryByRole("table", { name: "Service coverage" })).toBeNull();
    expect(screen.getByRole("link", { name: "Add a service" }).getAttribute("href")).toBe(
      "/estate/services/new",
    );
    expect(screen.getByText(/No services are catalogued yet/)).toBeTruthy();
  });
});

describe("Estate Reports row (spec 056)", () => {
  it("links the Drift report beside Backups, Health and Storage", () => {
    const router = createMemoryRouter([{ path: "/", element: <HydrateFallback /> }]);
    render(<RouterProvider router={router} />);
    const row = screen.getByRole("navigation", { name: "Reports" });
    expect(
      within(row)
        .getAllByRole("link")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Backups report", "/estate/reports/backups"],
      ["Health report", "/estate/reports/health"],
      ["Storage report", "/estate/reports/storage"],
      ["Drift report", "/estate/reports/drift"],
      ["Logs report", "/estate/reports/logs"],
    ]);
  });

  it("keeps the same links on the loaded page (D21)", async () => {
    renderPage({ coverage: { columns: [], rows: [], sources: [] }, catalog });
    await screen.findByRole("link", { name: "node-example-01" });
    const row = screen.getByRole("navigation", { name: "Reports" });
    expect(
      within(row)
        .getAllByRole("link")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Backups report", "/estate/reports/backups"],
      ["Health report", "/estate/reports/health"],
      ["Storage report", "/estate/reports/storage"],
      ["Drift report", "/estate/reports/drift"],
      ["Logs report", "/estate/reports/logs"],
    ]);
  });
});
