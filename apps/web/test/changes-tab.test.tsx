// Spec 043 T021: the Changes tab on VM and node pages. api is mocked; each tab's loader fixes
// the entity, so only that entity's events are asked for and shown.
import type { TimelineEventView, TimelinePage } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NodeLayout from "../app/routes/estate.nodes.$node";
import NodeOverview from "../app/routes/estate.nodes.$node._index";
import NodeChangesTab, {
  clientLoader as nodeChangesLoader,
} from "../app/routes/estate.nodes.$node.changes";
import StackChangesTab, {
  clientLoader as stackChangesLoader,
} from "../app/routes/estate.stacks.$stack.changes";
import VmLayout from "../app/routes/estate.vms.$vmid";
import VmOverview from "../app/routes/estate.vms.$vmid._index";
import VmChangesTab, {
  clientLoader as vmChangesLoader,
} from "../app/routes/estate.vms.$vmid.changes";
import { TWO_DEPLOYS } from "./deploy-fixtures";
import { IMAGE_DRIFT } from "./drift-fixtures";

const listTimeline = vi.fn();
const getStackDrift = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  listTimeline: (...args: unknown[]) => listTimeline(...args),
  getStackDrift: (...args: unknown[]) => getStackDrift(...args),
}));

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
type LooseTab = (props: { loaderData: unknown; params: unknown }) => React.ReactNode;
const Vm = VmLayout as unknown as Loose;
const Node = NodeLayout as unknown as Loose;
const VmChanges = VmChangesTab as unknown as LooseTab;
const NodeChanges = NodeChangesTab as unknown as LooseTab;

beforeEach(() => {
  listTimeline.mockReset();
  getStackDrift.mockReset();
  getStackDrift.mockResolvedValue(null);
});
afterEach(cleanup);

const op = { kind: "operator" as const, subject: "ada", issuer: "https://idp.example.internal" };
const ev = (id: string, entity: string): TimelineEventView => ({
  id,
  at: "2026-12-09T11:50:00Z",
  kind: "plan.proposed",
  actor: op,
  via: null,
  summary: `Summary ${id}`,
  entity,
  outcome: null,
  link: `/plans/${id}`,
  source: "audit",
});
const page = (events: TimelineEventView[]): TimelinePage => ({
  events,
  nextCursor: null,
  unreachable: [],
});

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
const node = { name: "node-example-01", status: "online" };
const inventory = { vms: [vm], nodes: [node], stale: false, confirmedAt: null };

function renderVm(path: string, changes: unknown) {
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
              <Vm
                loaderData={{
                  vm,
                  stale: false,
                  confirmedAt: null,
                  vmid: "9001",
                  canBackUp: false,
                  tabs: ["overview", "snapshots", "changes"],
                }}
              />
            ),
            children: [
              { index: true, element: <VmOverview /> },
              {
                path: "changes",
                element: <VmChanges loaderData={changes} params={{ vmid: "9001" }} />,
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

function renderNode(path: string, changes: unknown) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "estate/nodes/:node",
            element: (
              <Node
                loaderData={{
                  node,
                  inventory,
                  canBackUp: false,
                  name: node.name,
                  tabs: ["overview", "changes"],
                }}
              />
            ),
            children: [
              { index: true, element: <NodeOverview /> },
              {
                path: "changes",
                element: <NodeChanges loaderData={changes} params={{ node: "node-example-01" }} />,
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

const request = (path: string) => new Request(`http://localhost${path}`);

describe("Changes tab", () => {
  it("is in the VM's tab list, last, with its own address", async () => {
    renderVm("/estate/vms/9001/changes", { page: page([]), error: null });
    await screen.findByRole("heading", { name: "vm-example-01", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Snapshots", "Changes"]);
    expect(tabs.at(-1)?.getAttribute("href")).toBe("/estate/vms/9001/changes");
  });

  it("is in the node's tab list with its own address", async () => {
    renderNode("/estate/nodes/node-example-01/changes", { page: page([]), error: null });
    await screen.findByRole("heading", { name: "node-example-01", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => [t.textContent, t.getAttribute("href")])).toEqual([
      ["Overview", "/estate/nodes/node-example-01"],
      ["Changes", "/estate/nodes/node-example-01/changes"],
    ]);
  });

  it("asks for only the VM's events and shows them without an entity filter", async () => {
    listTimeline.mockResolvedValue(page([ev("a", "vm:9001")]));
    const data = await vmChangesLoader({
      request: request("/estate/vms/9001/changes?window=24h"),
      params: { vmid: "9001" },
    } as never);
    expect(listTimeline).toHaveBeenCalledTimes(1);
    expect(listTimeline.mock.calls[0]?.[0]).toMatchObject({ entity: "vm:9001" });
    renderVm("/estate/vms/9001/changes", data);
    await screen.findByText("Summary a");
    expect(screen.queryByLabelText("Entity")).toBeNull();
  });

  it("asks for only the node's events", async () => {
    listTimeline.mockResolvedValue(page([ev("n", "node:node-example-01")]));
    const data = await nodeChangesLoader({
      request: request("/estate/nodes/node-example-01/changes"),
      params: { node: "node-example-01" },
    } as never);
    expect(listTimeline.mock.calls[0]?.[0]).toMatchObject({ entity: "node:node-example-01" });
    renderNode("/estate/nodes/node-example-01/changes", data);
    await screen.findByText("Summary n");
  });

  it("asks for only the stack's events (spec 044)", async () => {
    const key = "docker-example-01/demo-shop";
    listTimeline.mockResolvedValue(page([ev("s", `stack:${key}`)]));
    const data = await stackChangesLoader({
      request: request(`/estate/stacks/${encodeURIComponent(key)}/changes`),
      params: { stack: key },
    } as never);
    expect(listTimeline.mock.calls[0]?.[0]).toMatchObject({ entity: `stack:${key}` });
    const Stack = StackChangesTab as unknown as LooseTab;
    render(
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: "/estate/stacks/:stack/changes",
              element: <Stack loaderData={data} params={{ stack: key }} />,
            },
          ],
          { initialEntries: [`/estate/stacks/${encodeURIComponent(key)}/changes`] },
        )}
      />,
    );
    await screen.findByText("Summary s");
  });

  it("shows the stack's deploys above the timeline, and the loader reads them (spec 058)", async () => {
    const key = "docker-example-01/demo-shop";
    listTimeline.mockResolvedValue(page([ev("s", `stack:${key}`)]));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).startsWith("/api/deploys")
          ? Response.json(TWO_DEPLOYS)
          : Response.json({ error: { code: "not-found", message: "no" } }, { status: 404 }),
      ),
    );
    const data = await stackChangesLoader({
      request: request(`/estate/stacks/${encodeURIComponent(key)}/changes`),
      params: { stack: key },
    } as never);
    expect(vi.mocked(fetch).mock.calls.map((c) => c[0])).toContain(
      `/api/deploys?stack=${encodeURIComponent(key)}`,
    );
    const Stack = StackChangesTab as unknown as LooseTab;
    render(
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: "/estate/stacks/:stack/changes",
              element: <Stack loaderData={data} params={{ stack: key }} />,
            },
          ],
          { initialEntries: [`/estate/stacks/${encodeURIComponent(key)}/changes`] },
        )}
      />,
    );
    await screen.findByRole("table", { name: "Deploy history" });
    await screen.findByText("Summary s");
    vi.unstubAllGlobals();
  });

  it("shows the empty state with a wider window", async () => {
    renderVm("/estate/vms/9001/changes", { page: page([]), error: null });
    await screen.findByText("No changes in this window.");
    expect(screen.getByRole("button", { name: "Show all time" })).toBeTruthy();
  });

  describe("stack: Declared vs running (spec 056 US2)", () => {
    const key = "docker-example-01/demo-shop";
    const renderStack = async () => {
      const data = await stackChangesLoader({
        request: request(`/estate/stacks/${encodeURIComponent(key)}/changes`),
        params: { stack: key },
      } as never);
      const Stack = StackChangesTab as unknown as LooseTab;
      render(
        <RouterProvider
          router={createMemoryRouter(
            [
              {
                path: "/estate/stacks/:stack/changes",
                element: <Stack loaderData={data} params={{ stack: key }} />,
              },
            ],
            { initialEntries: [`/estate/stacks/${encodeURIComponent(key)}/changes`] },
          )}
        />,
      );
    };

    it("reads the stack's drift by host and stack name", async () => {
      listTimeline.mockResolvedValue(page([]));
      await renderStack();
      expect(getStackDrift).toHaveBeenCalledWith("docker-example-01", "demo-shop");
    });

    it("shows declared and running image per unit, and the findings", async () => {
      listTimeline.mockResolvedValue(page([ev("s", `stack:${key}`)]));
      getStackDrift.mockResolvedValue(IMAGE_DRIFT);
      await renderStack();
      const section = await screen.findByRole("region", { name: "Declared vs running" });
      const table = within(section).getByRole("table", { name: "Units" });
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((h) => h.textContent),
      ).toEqual(["Unit", "Declared", "Running"]);
      const web = within(table).getByRole("row", { name: /web/ });
      expect(web.textContent).toContain("registry.example.internal/web:1.4");
      expect(web.textContent).toContain("registry.example.internal/web:1.5");
      expect(
        within(section).getByText(
          "web: declared registry.example.internal/web:1.4, running registry.example.internal/web:1.5",
        ),
      ).toBeTruthy();
      // The changes list is still there.
      await screen.findByText("Summary s");
    });

    it("adds an On host column when an on-host source reports", async () => {
      listTimeline.mockResolvedValue(page([]));
      getStackDrift.mockResolvedValue({
        ...IMAGE_DRIFT,
        onHost: "drifted",
        units: IMAGE_DRIFT.units.map((u) => ({
          ...u,
          onHost: "registry.example.internal/web:1.3",
        })),
      });
      await renderStack();
      const table = await screen.findByRole("table", { name: "Units" });
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((h) => h.textContent),
      ).toEqual(["Unit", "Declared", "On host", "Running"]);
    });

    it("is left out when no source or runtime knows the stack, or the read fails", async () => {
      listTimeline.mockResolvedValue(page([ev("s", `stack:${key}`)]));
      await renderStack();
      await screen.findByText("Summary s");
      expect(screen.queryByRole("region", { name: "Declared vs running" })).toBeNull();
      cleanup();
      getStackDrift.mockImplementation(() => Promise.reject(new Error("boom")));
      await renderStack();
      await screen.findByText("Summary s");
      expect(screen.queryByRole("region", { name: "Declared vs running" })).toBeNull();
    });
  });
});
