// Spec 110 T007: the node Overview's Housekeeping panel: updates, disks, firewall, the wearout
// state, and "Refresh update list" creating a plan and landing on its page. The api module's plan
// creation is mocked.
import type { NodeHousekeepingView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NodeHousekeeping } from "../app/components/node-housekeeping";

const createNodeRefreshPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createNodeRefreshPlan: (...args: unknown[]) => createNodeRefreshPlan(...args),
}));

beforeEach(() => {
  createNodeRefreshPlan.mockReset();
});
afterEach(cleanup);

const view = (over: Partial<NodeHousekeepingView> = {}): NodeHousekeepingView => ({
  instance: "demo",
  node: "node-a",
  readAt: "2026-12-12T10:00:00.000Z",
  updates: {
    pending: 2,
    security: 1,
    packages: [
      { name: "libssl3", currentVersion: "3.0.11-1", newVersion: "3.0.13-1", security: true },
      { name: "tzdata", currentVersion: null, newVersion: "2024b-1", security: false },
    ],
    truncated: false,
    securitySince: "2026-12-12T09:00:00.000Z",
  },
  disks: [
    {
      device: "/dev/sda",
      model: "Example SSD A",
      kind: "ssd",
      sizeBytes: 500_000_000_000,
      smart: "passed",
      wearoutPct: 12,
      state: "up",
    },
    {
      device: "/dev/sdb",
      model: "Example SSD B",
      kind: "ssd",
      sizeBytes: 250_000_000_000,
      smart: "passed",
      wearoutPct: 85,
      state: "degraded",
    },
  ],
  firewall: { cluster: true, node: false },
  checks: [],
  canRefresh: true,
  wearoutPct: 80,
  securityGraceDays: 7,
  ...over,
});

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname}</p>;
}

const renderPanel = (v: NodeHousekeepingView) => {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok" }),
        children: [
          { path: "x", element: <NodeHousekeeping view={v} /> },
          { path: "plans/:id", element: <Where /> },
        ],
      },
    ],
    { initialEntries: ["/x"] },
  );
  return render(<RouterProvider router={router} />);
};

describe("the Housekeeping panel", () => {
  it("lists the pending packages, the disks with their state, and the firewall", async () => {
    renderPanel(view());
    const panel = await screen.findByRole("region", { name: "Housekeeping" });
    expect(within(panel).getByText("Pending updates (2, 1 security)")).toBeTruthy();
    expect(within(panel).getByText("libssl3")).toBeTruthy();
    expect(within(panel).getByText("none")).toBeTruthy();
    const sdb = panel.querySelector('[data-disk="/dev/sdb"]');
    expect(sdb?.textContent).toContain("85% used");
    expect(sdb?.querySelector('[data-state="degraded"]')).not.toBeNull();
    expect(panel.querySelector('[data-disk="/dev/sda"] [data-state="up"]')).not.toBeNull();
    expect(within(panel).getByText("Cluster").nextElementSibling?.textContent).toBe("on");
    expect(within(panel).getByText("Node").nextElementSibling?.textContent).toBe("off");
  });

  it("shows unknown updates with the reason beside disks and firewall (spec 128)", async () => {
    const reason =
      "the pending updates could not be read: the token lacks Sys.Modify on /nodes/node-a, which the pending updates list needs";
    renderPanel(
      view({
        updates: null,
        checks: [
          {
            id: "housekeeping:demo/node-a/updates",
            name: "updates",
            state: "unknown",
            detail: reason,
          },
        ],
      }),
    );
    const panel = await screen.findByRole("region", { name: "Housekeeping" });
    const updates = within(panel).getByRole("region", { name: "Pending updates" });
    expect(updates.textContent).toContain("Unknown");
    expect(updates.textContent).toContain("the token lacks Sys.Modify on /nodes/node-a");
    expect(panel.querySelector('[data-disk="/dev/sdb"]')).not.toBeNull();
    expect(within(panel).getByText("Cluster").nextElementSibling?.textContent).toBe("on");
  });

  it("says when the list was cut", async () => {
    const base = view();
    renderPanel(
      view({ updates: { ...(base.updates as object), pending: 80, truncated: true } as never }),
    );
    expect(await screen.findByText(/Showing the first 2 of 80 packages/)).toBeTruthy();
  });

  it("plans a refresh and lands on the plan page", async () => {
    createNodeRefreshPlan.mockResolvedValue({ id: "plan-1" });
    renderPanel(view());
    await userEvent.click(await screen.findByRole("button", { name: "Refresh update list" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/plan-1"));
    expect(createNodeRefreshPlan).toHaveBeenCalledWith("node-a", "tok");
  });

  it("shows the refusal and stays put when the plan is refused", async () => {
    createNodeRefreshPlan.mockImplementation(() =>
      Promise.reject(new Error("the node could not be read; try again")),
    );
    renderPanel(view());
    await userEvent.click(await screen.findByRole("button", { name: "Refresh update list" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
  });

  it("offers no refresh when the adapter cannot", async () => {
    renderPanel(view({ canRefresh: false }));
    await screen.findByRole("region", { name: "Housekeeping" });
    expect(screen.queryByRole("button", { name: "Refresh update list" })).toBeNull();
  });
});
