// Spec 060 T015/T016: the Share page (layout and tabs), the Storage report, the Settings section,
// the Inbox chart body and the VM Overview disk forecast. The API is mocked at the module edge;
// loader data is handed to the routes.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { StorageSettings } from "../app/components/storage/storage-settings";
import { SIGNED_OUT } from "../app/lib/api";
import StorageReportPage from "../app/routes/estate.reports.storage";
import ShareLayout from "../app/routes/estate.shares.$instance.$share";
import ShareOverview from "../app/routes/estate.shares.$instance.$share._index";
import ShareDependencies from "../app/routes/estate.shares.$instance.$share.dependencies";
import VmOverview from "../app/routes/estate.vms.$vmid._index";
import { PLAN_ITEM } from "./inbox-fixture";
import { detail, forecast, GB, report, share } from "./storage-fixtures";

const createRemountPlan = vi.fn();
const getStorageInstances = vi.fn();
const getStorageProbes = vi.fn();
const getInstanceShares = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createRemountPlan: (...a: unknown[]) => createRemountPlan(...a),
  getStorageInstances: (...a: unknown[]) => getStorageInstances(...a),
  getStorageProbes: (...a: unknown[]) => getStorageProbes(...a),
  getInstanceShares: (...a: unknown[]) => getInstanceShares(...a),
}));

beforeEach(() => {
  createRemountPlan.mockReset();
  getStorageInstances.mockReset();
  getStorageProbes.mockReset();
  getInstanceShares.mockReset();
  getInstanceShares.mockResolvedValue(null);
});
afterEach(cleanup);

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Layout = ShareLayout as unknown as Loose;
const Report = StorageReportPage as unknown as Loose;

function renderShare(
  path: string,
  layout: { detail: unknown; remountAvailable?: boolean },
  children: { index?: boolean; path?: string; element: React.ReactNode }[],
) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "estate/shares/:instance/:share",
            element: (
              <Layout
                loaderData={{
                  remountAvailable: true,
                  instance: "nas-a",
                  share: "media",
                  ...layout,
                }}
              />
            ),
            children,
          },
          { path: "plans/:id", element: <p>plan page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Share page", () => {
  it("shows the header, the four tabs, the facts, the chart and the mounts", async () => {
    renderShare("/estate/shares/nas-a/media", { detail: detail() }, [
      { index: true, element: <ShareOverview /> },
    ]);
    await screen.findByRole("heading", { name: "nas-a/media", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Overview",
      "Health",
      "Dependencies",
      "Changes",
    ]);
    expect(tabs.map((t) => t.getAttribute("href"))).toEqual([
      "/estate/shares/nas-a/media",
      "/estate/shares/nas-a/media/health",
      "/estate/shares/nas-a/media/dependencies",
      "/estate/shares/nas-a/media/changes",
    ]);
    expect(screen.getByText("Volume 1 (normal)")).toBeTruthy();
    expect(screen.getByText("nfs")).toBeTruthy();
    expect(screen.getByText(/220 GB \(55%\)/)).toBeTruthy();
    // The capacity chart: a chart block, the fill date in words, and the dashed forecast series.
    expect(document.querySelector('[data-slot="chart-block"]')).not.toBeNull();
    expect(screen.getByText(/Fills around 2026-12-21/)).toBeTruthy();
    const mounts = screen.getByRole("table", { name: "Client mounts" });
    expect(within(mounts).getByRole("link", { name: "app-01.example.internal" })).toBeTruthy();
    const badges = Array.from(mounts.querySelectorAll('[data-slot="status-badge"]'));
    expect(badges.map((b) => b.getAttribute("data-state"))).toEqual(["down", "up"]);
  });

  it("offers Remount for the stale mount only, and proposes the plan on click", async () => {
    createRemountPlan.mockResolvedValue({ id: "plan-1" });
    renderShare("/estate/shares/nas-a/media", { detail: detail() }, [
      { index: true, element: <ShareOverview /> },
    ]);
    const buttons = await screen.findAllByRole("button", { name: /^Remount/ });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0] as HTMLElement);
    expect(createRemountPlan).toHaveBeenCalledWith(
      { host: "app-01.example.internal", mountPoint: "/mnt/media", share: "nas-a/media" },
      "tok-1",
    );
    await screen.findByText("plan page");
  });

  it("offers no Remount when no probe can remount", async () => {
    renderShare("/estate/shares/nas-a/media", { detail: detail(), remountAvailable: false }, [
      { index: true, element: <ShareOverview /> },
    ]);
    await screen.findByRole("table", { name: "Client mounts" });
    expect(screen.queryByRole("button", { name: /^Remount/ })).toBeNull();
  });

  it("says when there is not enough history, and when no mount is declared", async () => {
    const d = detail({
      share: share({ mounts: [], capacity: "unknown", fillDate: null }),
      forecast: forecast({ state: "unknown", fillDate: null, slopeBytesPerDay: null, spanDays: 2 }),
    });
    renderShare("/estate/shares/nas-a/media", { detail: d }, [
      { index: true, element: <ShareOverview /> },
    ]);
    await screen.findByText("Not enough history yet (2 days)");
    expect(screen.getByText(/No client mount of this share is declared/)).toBeTruthy();
  });

  it("names TASK-47 on the Dependencies tab", async () => {
    renderShare("/estate/shares/nas-a/media/dependencies", { detail: detail() }, [
      { path: "dependencies", element: <ShareDependencies /> },
    ]);
    await screen.findByText(/TASK-47/);
  });

  it("says when the share is not reported", async () => {
    renderShare("/estate/shares/nas-a/media", { detail: null }, [
      { index: true, element: <ShareOverview /> },
    ]);
    await screen.findByRole("heading", { name: "Share not found" });
  });
});

function renderReport(loaderData: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "estate/reports/storage", element: <Report loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: ["/estate/reports/storage"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Storage report", () => {
  it("opens on Needs you with the sentence and the worst store first, in words", async () => {
    renderReport({ report: report() });
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "1 of 4 stores have room. 3 need you.",
    );
    const keys = Array.from(document.querySelectorAll('[data-slot="report-row"]')).map((r) =>
      r.getAttribute("data-subject"),
    );
    expect(keys).toEqual(["volume:nas-a/volume_1", "share:nas-a/media", "share:nas-b/scratch"]);
    const media = document.querySelector('[data-subject="share:nas-a/media"]') as HTMLElement;
    expect(media.textContent).toContain("Fills around 2026-12-21.");
    expect(media.getAttribute("href")).toBe("/estate/shares/nas-a/media");
    const volume = document.querySelector('[data-subject="volume:nas-a/volume_1"]') as HTMLElement;
    expect(volume.textContent).toContain("Full: use is at or over the limit.");
    expect(volume.getAttribute("href")).toBeNull();
  });

  it("names an unreachable instance in an alert and on its stores", async () => {
    renderReport({ report: report() });
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toContain("Source nas-b is unreachable");
    const scratch = document.querySelector('[data-subject="share:nas-b/scratch"]') as HTMLElement;
    expect(scratch.textContent).toContain("Its storage instance nas-b cannot be reached.");
  });

  it("lists every store under All, with its use and state", async () => {
    renderReport({ report: report() });
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    await userEvent.click(screen.getByRole("tab", { name: /All/ }));
    // The All tab renders after the ?tab= navigation settles.
    await waitFor(() =>
      expect(document.querySelectorAll('[data-slot="report-row"]')).toHaveLength(4),
    );
    const disk = document.querySelector('[data-subject="vm:9001/disk"]') as HTMLElement;
    expect(disk.getAttribute("href")).toBe("/estate/vms/9001");
    expect(disk.textContent).toContain("8 GB of 20 GB (40%)");
    expect(disk.querySelector('[data-slot="status-badge"]')?.getAttribute("data-state")).toBe(
      "unknown",
    );
  });

  it("says when no storage is configured", async () => {
    renderReport({ report: null });
    await screen.findByText(/No storage is configured/);
  });

  it("shows the sign-in card when signed out", async () => {
    renderReport(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });
});

function renderSettings() {
  const router = createMemoryRouter([
    {
      id: "root",
      path: "/",
      loader: () => ({ csrf: "tok-1" }),
      element: <StorageSettings />,
    },
  ]);
  return render(<RouterProvider router={router} />);
}

describe("Settings: Storage", () => {
  it("lists instances and probes with adapter, last report and reachability", async () => {
    getStorageInstances.mockResolvedValue(report().instances);
    getStorageProbes.mockResolvedValue([
      {
        name: "ssh",
        kind: "ssh",
        remount: true,
        mounts: 3,
        reachable: true,
        lastReadAt: "2026-12-01T12:00:00.000Z",
        error: null,
      },
    ]);
    renderSettings();
    const instances = await screen.findByRole("list", { name: "Storage instances" });
    const rows = within(instances).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("nas-a"),
      expect.stringContaining("Unreachable: Unreachable"),
    ]);
    const probes = screen.getByRole("list", { name: "Mount probes" });
    expect(within(probes).getByText(/^Reachable, last report/)).toBeTruthy();
    expect(within(probes).queryByText("can remount")).toBeNull();
    await userEvent.click(within(probes).getByRole("button", { name: "Details of ssh" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("can remount")).toBeTruthy();
    expect(within(dialog).getByText("ssh", { selector: "dd" })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await userEvent.click(within(instances).getByRole("button", { name: "Details of nas-a" }));
    const d2 = await screen.findByRole("dialog");
    expect(within(d2).getByRole("button", { name: "Re-scan nas-a" })).toBeTruthy();
  });

  it("renders nothing without storage, and an alert when the read fails", async () => {
    getStorageInstances.mockResolvedValue([]);
    getStorageProbes.mockResolvedValue([]);
    const { container } = renderSettings();
    await waitFor(() => expect(getStorageInstances).toHaveBeenCalled());
    await waitFor(() =>
      expect(container.querySelector('[data-slot="storage-settings"]')).toBeNull(),
    );
    cleanup();
    getStorageInstances.mockRejectedValue(new Error("down"));
    renderSettings();
    await screen.findByRole("alert");
  });
});

describe("Inbox chart body", () => {
  it("is registered for storage.will-fill and draws the item's chart", () => {
    const Body = evidenceBodyFor("storage.will-fill");
    expect(Body).not.toBeNull();
    if (!Body) return;
    const chart = {
      series: [{ label: "Used", points: [{ t: "2026-12-01T00:00:00Z", v: 100 }] }],
      threshold: { label: "Total", value: 200 },
      unit: "GB",
      lastValueText: "100 GB of 200 GB used (50%)",
      table: { columns: [{ key: "a", label: "A", type: "text" as const }], rows: [{ a: "x" }] },
    };
    render(
      <Body item={{ ...PLAN_ITEM, kind: "storage.will-fill", body: { kind: "chart", chart } }} />,
    );
    expect(document.querySelector('[data-slot="chart-block"]')).not.toBeNull();
    cleanup();
    render(<Body item={{ ...PLAN_ITEM, kind: "storage.will-fill" }} />);
    expect(screen.getByText(/no chart/)).toBeTruthy();
  });
});

describe("VM Overview disk forecast", () => {
  const vm = {
    vmid: 9001,
    name: "vm-example-01",
    node: "node-example-01",
    status: "running",
    lock: null,
    cpu: { count: 2, used: 0.1 },
    memory: { used: GB, max: 2 * GB },
    disk: { max: 20 * GB },
    uptimeSec: 3600,
  };
  const ctx = (diskForecast: unknown) => ({
    vm,
    stacks: [],
    stale: false,
    canBackUp: false,
    hasAgentRuntime: false,
    diskForecast,
  });

  it("shows the disk chart where samples exist and nothing where they do not", async () => {
    // The overview reads the outlet context; a parent route provides it.
    const withCtx = (diskForecast: unknown) => {
      const router = createMemoryRouter(
        [
          {
            id: "root",
            path: "/",
            loader: () => ({ csrf: "tok-1" }),
            element: <Outlet context={ctx(diskForecast)} />,
            children: [{ index: true, element: <VmOverview /> }],
          },
        ],
        { initialEntries: ["/"] },
      );
      return render(<RouterProvider router={router} />);
    };
    withCtx(forecast({ subject: "vm:9001/disk" }));
    // Spec 160: the disk is one line that opens to the chart.
    await screen.findByRole("heading", { name: "Disk" });
    expect(document.querySelector('details[data-slot="disk-line"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="chart-block"]')).not.toBeNull();
    cleanup();
    withCtx(null);
    await screen.findByRole("heading", { name: "What runs here" });
    expect(screen.queryByRole("heading", { name: "Disk" })).toBeNull();
    expect(document.querySelector('[data-slot="chart-block"]')).toBeNull();
  });
});
