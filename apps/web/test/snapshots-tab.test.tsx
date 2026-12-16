// Spec 050 T003: the Snapshots tab with two groups, Delete per row, Plan clean-up, plan links, the
// past-the-rule marker and the empty safety state. The api module's plan creation is mocked.
import type { SnapshotListView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VmSnapshots } from "../app/components/vm-snapshots";

const createPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createPlan: (...args: unknown[]) => createPlan(...args),
}));

beforeEach(() => {
  createPlan.mockReset();
  createPlan.mockResolvedValue({ id: "urn:example:plan:new" });
});
afterEach(cleanup);

const NOW_MS = Date.parse("2026-12-11T12:00:00Z");

const snap = (name: string, over: Partial<SnapshotListView["snapshots"][number]> = {}) => ({
  name,
  takenAt: "2026-12-09T12:00:00Z",
  description: "",
  includesMemory: false,
  parent: null,
  safety: false,
  planId: null,
  pastKeepRule: false,
  ...over,
});

const list = (snapshots: SnapshotListView["snapshots"]): SnapshotListView => ({
  vm: { vmid: 9001, node: "node-example-01", name: "vm-example-01" },
  snapshots,
});

const vm: { vmid: number; name: string; status: string; lock: string | null } = {
  vmid: 9001,
  name: "vm-example-01",
  status: "running",
  lock: null,
};

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderTab(snapshots: SnapshotListView, vmOver: Partial<typeof vm> = {}) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok" }),
        children: [
          {
            path: "x",
            element: (
              <VmSnapshots
                vm={{ ...vm, ...vmOver }}
                stale={false}
                snapshots={snapshots}
                snapshotError={null}
                nowMs={NOW_MS}
              />
            ),
          },
          { path: "plans/:id", element: <Where /> },
          { path: "agents", element: <Where /> },
        ],
      },
    ],
    { initialEntries: ["/x"] },
  );
  return render(<RouterProvider router={router} />);
}

const group = (name: string) => screen.findByRole("region", { name });

describe("Snapshots tab groups", () => {
  it("splits the operator's snapshots from the safety snapshots", async () => {
    renderTab(
      list([
        snap("before-upgrade"),
        snap("ip-safety-aaaa1111", { safety: true, planId: "urn:example:plan:p1" }),
      ]),
    );
    const mine = await group("Snapshots");
    const safety = await group("Safety snapshots");
    expect(within(mine).getByText("before-upgrade")).toBeTruthy();
    expect(within(mine).queryByText("ip-safety-aaaa1111")).toBeNull();
    expect(within(safety).getByText("ip-safety-aaaa1111")).toBeTruthy();
    expect(within(safety).queryByText("before-upgrade")).toBeNull();
  });

  it("shows a safety row's age and a link to the plan that took it", async () => {
    renderTab(
      list([
        snap("ip-safety-aaaa1111", { safety: true, planId: "urn:example:plan:p1" }),
        snap("ip-safety-bbbb2222", { safety: true, planId: null }),
      ]),
    );
    const safety = await group("Safety snapshots");
    expect(within(safety).getAllByText(/2d 0h ago/).length).toBe(2);
    const links = within(safety).getAllByRole("link", { name: "Open the plan" });
    expect(links.length).toBe(1);
    expect(links[0]?.getAttribute("href")).toBe("/plans/urn%3Aexample%3Aplan%3Ap1");
  });

  it("marks a safety row past the keep rule, and only that one", async () => {
    renderTab(
      list([
        snap("ip-safety-aaaa1111", { safety: true, pastKeepRule: true }),
        snap("ip-safety-bbbb2222", { safety: true }),
      ]),
    );
    const safety = await group("Safety snapshots");
    expect(within(safety).getAllByText("past the keep rule").length).toBe(1);
  });

  it("keeps Roll back and the new-snapshot form", async () => {
    renderTab(list([snap("before-upgrade")]));
    await group("Snapshots");
    expect(screen.getByRole("button", { name: "Roll back to before-upgrade" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take snapshot" })).toBeTruthy();
  });
});

describe("Delete and Plan clean-up", () => {
  it("plans a delete of one name and opens the plan", async () => {
    const user = userEvent.setup();
    renderTab(list([snap("before-upgrade"), snap("ip-safety-aaaa1111", { safety: true })]));
    await user.click(await screen.findByRole("button", { name: "Delete ip-safety-aaaa1111" }));
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe("/plans/urn%3Aexample%3Aplan%3Anew"),
    );
    expect(createPlan).toHaveBeenCalledWith(
      "snapshot.delete",
      9001,
      { names: ["ip-safety-aaaa1111"] },
      "tok",
    );
  });

  it("offers Delete on an operator's row too", async () => {
    const user = userEvent.setup();
    renderTab(list([snap("before-upgrade")]));
    await user.click(await screen.findByRole("button", { name: "Delete before-upgrade" }));
    await waitFor(() => expect(createPlan).toHaveBeenCalled());
    expect(createPlan.mock.calls[0]?.slice(0, 3)).toEqual([
      "snapshot.delete",
      9001,
      { names: ["before-upgrade"] },
    ]);
  });

  it("plans one delete of every name past the rule", async () => {
    const user = userEvent.setup();
    renderTab(
      list([
        snap("ip-safety-aaaa1111", { safety: true, pastKeepRule: true }),
        snap("ip-safety-bbbb2222", { safety: true, pastKeepRule: true }),
        snap("ip-safety-cccc3333", { safety: true }),
      ]),
    );
    await user.click(await screen.findByRole("button", { name: "Plan clean-up" }));
    await waitFor(() => expect(screen.getByTestId("where")).toBeTruthy());
    expect(createPlan).toHaveBeenCalledTimes(1);
    expect(createPlan).toHaveBeenCalledWith(
      "snapshot.delete",
      9001,
      { names: ["ip-safety-aaaa1111", "ip-safety-bbbb2222"] },
      "tok",
    );
  });

  it("caps a clean-up plan at 20 names", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 25 }, (_, i) =>
      snap(`ip-safety-${String(i).padStart(8, "0")}`, { safety: true, pastKeepRule: true }),
    );
    renderTab(list(many));
    await user.click(await screen.findByRole("button", { name: "Plan clean-up" }));
    await waitFor(() => expect(createPlan).toHaveBeenCalled());
    const params = (createPlan.mock.calls[0] ?? [])[2] as { names: string[] };
    expect(params.names.length).toBe(20);
  });

  it("hides Plan clean-up when no row is past the rule", async () => {
    renderTab(list([snap("ip-safety-aaaa1111", { safety: true })]));
    await group("Safety snapshots");
    expect(screen.queryByRole("button", { name: "Plan clean-up" })).toBeNull();
  });

  it("hides every plan action while the VM is locked", async () => {
    renderTab(list([snap("before-upgrade")]), { lock: "backup" });
    await group("Snapshots");
    expect(screen.queryByRole("button", { name: /^Delete / })).toBeNull();
  });
});

describe("Empty safety group", () => {
  it("says so and links to Automation for the clean-up schedule", async () => {
    renderTab(list([snap("before-upgrade")]));
    const safety = await group("Safety snapshots");
    expect(within(safety).getByText(/no safety snapshots/i)).toBeTruthy();
    expect(within(safety).getByText(/Propose safety snapshot clean-up/)).toBeTruthy();
    expect(within(safety).getByRole("link", { name: "Automation" }).getAttribute("href")).toBe(
      "/agents",
    );
  });
});
