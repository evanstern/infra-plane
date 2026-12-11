// Spec 045 T016: the Health tab on node, VM and stack pages. Each tab's loader asks for its own
// entity; the body shows that entity's checks, its host metrics as three numbers, and its findings.
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_OUT } from "../app/lib/api";
import { ENTITY_TABS } from "../app/lib/entity-tabs";
import NodeHealthTab, { clientLoader as nodeLoader } from "../app/routes/estate.nodes.$node.health";
import StackHealthTab, {
  clientLoader as stackLoader,
} from "../app/routes/estate.stacks.$stack.health";
import VmHealthTab, { clientLoader as vmLoader } from "../app/routes/estate.vms.$vmid.health";
import { DISK, DOWN, EMPTY_REPORT, entityView, UNCAPPED } from "./health-fixtures";

const getEntityHealth = vi.fn();
const inventoryFixture = {
  vms: [],
  nodes: [{ name: "node-example-01", status: "online" }],
  stale: false,
  confirmedAt: null,
};
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getEntityHealth: (...args: unknown[]) => getEntityHealth(...args),
  getInventory: () => Promise.resolve(inventoryFixture),
  getBackupCapabilities: () => Promise.resolve({ backupsCreate: false }),
}));

beforeEach(() => getEntityHealth.mockReset());
afterEach(cleanup);

type Tab = (props: { loaderData: unknown; params: unknown }) => React.ReactNode;

function renderTab(Component: Tab, loaderData: unknown, params: Record<string, string>) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [{ path: "x", element: <Component loaderData={loaderData} params={params} /> }],
      },
    ],
    { initialEntries: ["/x"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("tab registration", () => {
  it("puts Health after Overview on every kind, before Changes", () => {
    for (const kind of ["node", "vm", "stack"] as const) {
      const ids = ENTITY_TABS[kind].map((t) => t.id);
      expect(ids[0]).toBe("overview");
      expect(ids).toContain("health");
      expect(ids.indexOf("health")).toBeLessThan(ids.indexOf("changes"));
    }
    expect(ENTITY_TABS.vm.find((t) => t.id === "health")?.path).toBe("health");
  });
});

describe("Health tab loaders", () => {
  it("ask for their own entity key", async () => {
    getEntityHealth.mockResolvedValue(entityView());
    await vmLoader({ params: { vmid: "9001" } } as never);
    expect(getEntityHealth).toHaveBeenLastCalledWith("vm:9001");
    await nodeLoader({ params: { node: "node-example-01" } } as never);
    expect(getEntityHealth).toHaveBeenLastCalledWith("node:node-example-01");
    await stackLoader({ params: { stack: "docker-example-01/shop" } } as never);
    expect(getEntityHealth).toHaveBeenLastCalledWith("stack:docker-example-01/shop");
  });
});

describe("Health tab body", () => {
  it("shows the entity's checks, its metrics as three labelled numbers, and its findings", async () => {
    renderTab(VmHealthTab as unknown as Tab, entityView(), { vmid: "9001" });
    const checks = await screen.findByRole("region", { name: "Checks" });
    expect(within(checks).getByText("ssh")).toBeTruthy();
    expect(checks.querySelector('[data-family="Check"][data-state="up"]')).toBeTruthy();

    const metrics = screen.getByRole("region", { name: "Host metrics" });
    expect(within(metrics).getByText("CPU")).toBeTruthy();
    expect(within(metrics).getByText("Memory")).toBeTruthy();
    expect(within(metrics).getByText("Disk")).toBeTruthy();
    expect(within(metrics).getByText("91%")).toBeTruthy();

    const findings = screen.getByRole("region", { name: "Findings" });
    expect(within(findings).getByText(DISK.reason)).toBeTruthy();
  });

  it("lists a stack's uncapped logs finding", async () => {
    renderTab(
      StackHealthTab as unknown as Tab,
      entityView({ checks: [DOWN], metrics: [], findings: [UNCAPPED], worst: "down" }),
      { stack: "docker-example-01/shop" },
    );
    const findings = await screen.findByRole("region", { name: "Findings" });
    expect(within(findings).getByText(UNCAPPED.reason)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Host metrics" })).toBeNull();
  });

  it("says what is missing when the entity has nothing", async () => {
    renderTab(NodeHealthTab as unknown as Tab, entityView({ ...EMPTY_REPORT, worst: null }), {
      node: "node-example-01",
    });
    await screen.findByText(/No checks cover this entity/);
  });

  it("shows the sign-in card when signed out", async () => {
    renderTab(VmHealthTab as unknown as Tab, SIGNED_OUT, { vmid: "9001" });
    await screen.findByRole("link", { name: /sign in/i });
  });
});

describe("Health tab visibility on the node layout", () => {
  const load = async () => {
    const mod = await import("../app/routes/estate.nodes.$node");
    return (await mod.clientLoader({ params: { node: "node-example-01" } } as never)) as {
      tabs: string[];
    };
  };

  it("lists the tab when something reports on the node, and hides it otherwise", async () => {
    getEntityHealth.mockResolvedValueOnce(entityView());
    expect((await load()).tabs).toEqual(["overview", "health", "changes"]);
    getEntityHealth.mockResolvedValueOnce(entityView({ ...EMPTY_REPORT, worst: null }));
    expect((await load()).tabs).toEqual(["overview", "changes"]);
    getEntityHealth.mockRejectedValueOnce(new Error("boom"));
    expect((await load()).tabs).toEqual(["overview", "changes"]);
  });
});
