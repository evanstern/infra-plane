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

function layoutData(tabs: string[]) {
  return { vm, stale: false, confirmedAt: null, vmid: "9001", canBackUp: false, tabs };
}

function renderAt(
  path: string,
  tabs: string[],
  loaders: { snapshots?: unknown; backups?: unknown },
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
            element: <Layout loaderData={layoutData(tabs)} />,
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
    expect(screen.getByRole("heading", { name: "State" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Shut down/ })).toBeTruthy();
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

  it("shows the backup proof form on the Backups tab, without a second page heading", async () => {
    const detail = {
      subject: backupSubjects[2]?.subject,
      state: backupSubjects[2],
      recent: backupRecent,
      proofs: [],
    };
    renderAt("/estate/vms/9001/backups", ["overview", "backups", "snapshots"], {
      backups: { key: "vm:9001", detail, canBackUp: false, missing: false },
    });
    await screen.findByRole("heading", { name: "Record restore proof" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});
