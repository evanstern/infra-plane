// Spec 032, T005: the VM page as a layout with tab routes. Every function of the old page stays
// reachable: the snapshot list and form on Snapshots, the proof form on Backups.
import { backupRecent, backupSubjects } from "@infra-plane/ui/lib/fixtures";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import VmLayout from "../app/routes/estate.vms.$vmid";
import VmOverview from "../app/routes/estate.vms.$vmid._index";
import VmBackupsTab from "../app/routes/estate.vms.$vmid.backups";
import VmSnapshotsTab from "../app/routes/estate.vms.$vmid.snapshots";

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Layout = VmLayout as unknown as Loose;
const Snapshots = VmSnapshotsTab as unknown as Loose;
const Backups = VmBackupsTab as unknown as Loose;

afterEach(cleanup);

const vm = {
  vmid: 9001,
  name: "vm-example-01",
  node: "node-example-01",
  status: "running",
  lock: null,
  cpu: { count: 2, used: 0.1 },
  memory: { used: 1024 ** 3, max: 2 * 1024 ** 3 },
  disk: { max: 20 * 1024 ** 3 },
  uptimeSec: 3600,
};

function layoutData(tabs: string[], stacks: unknown[] = [], tabFlags: unknown = {}) {
  return {
    vm,
    stale: false,
    confirmedAt: null,
    vmid: "9001",
    canBackUp: false,
    tabs,
    stacks,
    tabFlags,
  };
}

function renderAt(
  path: string,
  tabs: string[],
  loaders: { snapshots?: unknown; backups?: unknown },
  stacks: unknown[] = [],
  tabFlags: unknown = {},
) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "estate/vms/:vmid",
            element: <Layout loaderData={layoutData(tabs, stacks, tabFlags)} />,
            children: [
              { index: true, element: <VmOverview /> },
              {
                path: "backups",
                element: <Backups loaderData={loaders.backups} />,
              },
              {
                path: "snapshots",
                element: <Snapshots loaderData={loaders.snapshots} />,
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

describe("VM layout and tabs", () => {
  it("shows the header, the actions and the tab list, with Overview first", async () => {
    renderAt("/estate/vms/9001", ["overview", "backups", "snapshots"], {});
    await screen.findByRole("heading", { name: "vm-example-01", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Backups", "Snapshots"]);
    expect(tabs.map((t) => t.getAttribute("href"))).toEqual([
      "/estate/vms/9001",
      "/estate/vms/9001/backups",
      "/estate/vms/9001/snapshots",
    ]);
    expect(screen.getByRole("heading", { name: "What runs here" })).toBeTruthy();
    // Spec 160: the State card and the Check this VM card are gone; the head's brief has the state.
    expect(screen.queryByRole("heading", { name: "State" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Check this VM" })).toBeNull();
    // Spec 142: the head has Console's place and an Actions menu, not a row of buttons.
    expect(screen.getByRole("button", { name: "Actions for vm-example-01" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Shut down/ })).toBeNull();
  });

  // Spec 160: the Health and Backups tabs show a dot when, and only when, the layout hands a flag.
  it("puts a dot on the Health and Backups tabs for the flags the layout hands the frame", async () => {
    renderAt("/estate/vms/9001", ["overview", "backups", "snapshots", "health"], {}, [], {
      health: { family: "Check", state: "down" },
      backups: { family: "Backup flag", state: "no-backup" },
    });
    await screen.findByRole("heading", { name: "vm-example-01", level: 1 });
    const tab = (name: string) =>
      within(screen.getByRole("navigation", { name: "Tabs" })).getByRole("link", {
        name: new RegExp(`^${name}`),
      });
    expect(within(tab("Health")).getByTitle("needs attention")).toBeTruthy();
    expect(within(tab("Backups")).getByTitle("needs attention")).toBeTruthy();
    expect(within(tab("Snapshots")).queryByTitle("needs attention")).toBeNull();
  });

  it("draws no dot where the layout hands no flag", async () => {
    renderAt("/estate/vms/9001", ["overview", "backups", "health"], {});
    await screen.findByRole("heading", { name: "vm-example-01", level: 1 });
    expect(screen.queryByTitle("needs attention")).toBeNull();
  });

  it("hides the Backups tab for a VM that is not a backup subject", async () => {
    renderAt("/estate/vms/9001", ["overview", "snapshots"], {});
    await screen.findByRole("heading", { name: "vm-example-01", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Snapshots"]);
  });

  it("lists snapshots with roll back and keeps the new-snapshot form", async () => {
    renderAt("/estate/vms/9001/snapshots", ["overview", "snapshots"], {
      snapshots: {
        snapshots: {
          snapshots: [
            {
              name: "before-upgrade",
              description: "",
              takenAt: "2026-12-09T12:00:00Z",
              includesMemory: false,
            },
          ],
        },
        snapshotError: null,
      },
    });
    await screen.findByText("before-upgrade");
    expect(screen.getByRole("button", { name: "Roll back to before-upgrade" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take snapshot" })).toBeTruthy();
  });

  it("shows the backup sentence and the record-by-hand form on the Backups tab, without a second page heading", async () => {
    const detail = {
      subject: backupSubjects[2]?.subject,
      state: backupSubjects[2],
      recent: backupRecent,
      proofs: [],
    };
    renderAt("/estate/vms/9001/backups", ["overview", "backups", "snapshots"], {
      backups: { key: "vm:9001", detail, canBackUp: false, missing: false },
    });
    await screen.findByText("Record a restore you did by hand");
    expect(document.querySelector("[data-slot=backup-brief]")?.textContent).toContain(
      "The last backup is from",
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  // Spec 160: the VM's stacks as one-line rows linking to the Stack page.
  it("lists the VM's stacks on the Overview as one-line rows linking to the Stack page, with their flag", async () => {
    renderAt("/estate/vms/9001", ["overview", "snapshots"], {}, [
      {
        host: "docker-example-01",
        name: "demo-shop",
        workloads: 3,
        running: 2,
        notRunning: 1,
        unhealthy: 0,
        reachable: true,
        flag: { family: "VM", state: "stopped" },
      },
      {
        host: "docker-example-01",
        name: "demo-wiki",
        workloads: 1,
        running: 1,
        notRunning: 0,
        unhealthy: 0,
        reachable: true,
        flag: null,
      },
    ]);
    await screen.findByRole("heading", { name: "What runs here" });
    expect(screen.queryByRole("table", { name: "Stacks" })).toBeNull();
    const link = screen.getByRole("link", { name: /demo-shop/ });
    expect(link.getAttribute("href")).toBe("/estate/stacks/docker-example-01%2Fdemo-shop");
    expect(link.textContent).toContain("2 of 3 containers running");
    expect(link.querySelector('[data-state="stopped"]')).toBeTruthy();
    const wiki = screen.getByRole("link", { name: /demo-wiki/ });
    expect(wiki.textContent).toContain("1 of 1 container running");
  });

  it("says nothing is known to run on a VM with no stacks", async () => {
    renderAt("/estate/vms/9001", ["overview", "snapshots"], {});
    await screen.findByRole("heading", { name: "What runs here" });
    expect(screen.getByText("Nothing is known to run on this VM.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Stacks" })).toBeNull();
  });

  it("shows the disk as one line that opens to the chart", async () => {
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
    const GiB = 1024 ** 3;
    const forecast = {
      subject: "vm:9001/disk",
      method: "linear",
      windowDays: 30,
      horizonDays: 90,
      samples: 2,
      spanDays: 30,
      slopeBytesPerDay: null,
      fillDate: null,
      usedPct: 50,
      state: "ok",
      points: [
        { at: at(30), usedBytes: 8 * GiB, totalBytes: 20 * GiB },
        { at: at(0), usedBytes: 10 * GiB, totalBytes: 20 * GiB },
      ],
    };
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/vms/:vmid",
              element: (
                <Layout loaderData={{ ...layoutData(["overview"]), diskForecast: forecast }} />
              ),
              children: [{ index: true, element: <VmOverview /> }],
            },
          ],
        },
      ],
      { initialEntries: ["/estate/vms/9001"] },
    );
    const { container } = render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Disk" });
    const line = container.querySelector<HTMLDetailsElement>('details[data-slot="disk-line"]');
    expect(line?.open).toBe(false);
    expect(line?.textContent).toContain("10.0 GiB of 20.0 GiB used");
    expect(line?.textContent).toContain("grew 2.0 GiB in 30 days");
    expect(line?.textContent).toContain("Show the chart");
    expect(container.querySelector('[data-slot="capacity-chart"]')).toBeTruthy();
  });
});
