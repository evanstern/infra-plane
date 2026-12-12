// Spec 074 T012: the Routes tab and the DNS records tab on a mapped service page, Plan sync, and
// the evidence body of network.out-of-sync. The API is stubbed; no proxy or DNS server is contacted.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { NetworkTabPage } from "../app/components/network/network-tab";
import { SIGNED_OUT } from "../app/lib/api";
import { ENTITY_TABS } from "../app/lib/entity-tabs";
import { loadNetworkTabsOrNull, loadRoutesTab, sourceProblem } from "../app/lib/network";
import { serviceTabs } from "../app/lib/services";
import { PLAN_ITEM } from "./inbox-fixture";

const getNetworkRoutes = vi.fn();
const getNetworkRecords = vi.fn();
const createNetworkPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getNetworkRoutes: (...a: unknown[]) => getNetworkRoutes(...a),
  getNetworkRecords: (...a: unknown[]) => getNetworkRecords(...a),
  createNetworkPlan: (...a: unknown[]) => createNetworkPlan(...a),
}));
const navigate = vi.fn();
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useNavigate: () => navigate,
}));

const source = (over: Record<string, unknown> = {}) => ({
  instance: "edge",
  kind: "proxy",
  adapter: "fake",
  service: "proxy",
  ok: true,
  errorWord: null,
  revision: "demo",
  ...over,
});
const route = (name: string, state: string, over: Record<string, unknown> = {}) => ({
  name,
  state,
  declared: "# managed\nroute: x",
  live: null,
  file: `fake-${name}.yml`,
  detail: null,
  ...over,
});

beforeEach(() => {
  for (const m of [getNetworkRoutes, getNetworkRecords, createNetworkPlan, navigate]) m.mockReset();
});
afterEach(cleanup);

const renderTab = async (kind: "routes" | "records", groups: unknown) => {
  const router = createMemoryRouter([
    {
      id: "root",
      path: "/",
      loader: () => ({ csrf: "csrf-token" }),
      element: <NetworkTabPage kind={kind} loaderData={groups as never} />,
    },
  ]);
  const out = render(<RouterProvider router={router} />);
  await waitFor(() =>
    expect(out.container.querySelector('[data-slot^="network-"]')).not.toBeNull(),
  );
  return out;
};

describe("tab registration", () => {
  it("lists Routes and DNS records on a service after Secrets, only when asked", () => {
    const ids = ENTITY_TABS.service.map((t) => t.id);
    expect(ids.indexOf("routes")).toBe(ids.indexOf("secrets") + 1);
    expect(ids.indexOf("dns-records")).toBe(ids.indexOf("routes") + 1);
    const base = { backups: false, health: false, logs: false, docs: false };
    expect(serviceTabs(base)).toEqual(["overview", "changes"]);
    expect(serviceTabs({ ...base, routes: true, records: true })).toEqual([
      "overview",
      "changes",
      "routes",
      "dns-records",
    ]);
  });
});

describe("lib/network", () => {
  it("shows the tabs only on the service an instance is mapped to", async () => {
    getNetworkRoutes.mockResolvedValue({ rows: [], sources: [source()] });
    getNetworkRecords.mockResolvedValue({
      rows: [],
      sources: [source({ instance: "lan", kind: "dns", service: "dns" })],
    });
    expect(await loadNetworkTabsOrNull("proxy")).toEqual({ routes: true, records: false });
    expect(await loadNetworkTabsOrNull("dns")).toEqual({ routes: false, records: true });
    expect(await loadNetworkTabsOrNull("shop")).toEqual({ routes: false, records: false });
  });

  it("hides both tabs when the read fails", async () => {
    getNetworkRoutes.mockRejectedValue(new Error("x"));
    getNetworkRecords.mockRejectedValue(new Error("x"));
    expect(await loadNetworkTabsOrNull("proxy")).toEqual({ routes: false, records: false });
  });

  it("loads each owned instance with its own rows", async () => {
    getNetworkRoutes.mockImplementation(async (id?: string) => ({
      rows: id ? [route("shop", "changed")] : [],
      sources: [source()],
    }));
    const groups = await loadRoutesTab("proxy");
    expect(groups).toHaveLength(1);
    expect(groups[0]?.rows[0]?.name).toBe("shop");
  });

  it("names a failed instance by its error word", () => {
    expect(sourceProblem(source({ ok: false, errorWord: "auth" }) as never)).toBe(
      "edge refused the credential.",
    );
    expect(sourceProblem(source() as never)).toBeNull();
  });
});

describe("Routes tab", () => {
  const groups = [
    {
      source: source(),
      rows: [route("shop", "changed"), route("docs", "in-sync"), route("legacy", "extra")],
    },
  ];

  it("lists each route with its state and the declared and live text", async () => {
    await renderTab("routes", groups);
    const table = screen.getByRole("table", { name: "Routes of edge" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getByText("changed")).toBeTruthy();
    expect(within(table).getByText("extra")).toBeTruthy();
    expect(within(table).getAllByText("Declared file").length).toBeGreaterThan(0);
  });

  it("Plan sync makes a route.sync plan and opens it", async () => {
    createNetworkPlan.mockResolvedValue({ id: "urn:infra-plane:plan:p1" });
    await renderTab("routes", groups);
    await userEvent.click(screen.getByRole("button", { name: "Plan sync of edge" }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(createNetworkPlan.mock.calls[0]?.slice(0, 2)).toEqual(["route.sync", "edge"]);
  });

  it("disables Plan sync when everything is in sync or the instance was not read", async () => {
    await renderTab("routes", [{ source: source(), rows: [route("docs", "in-sync")] }]);
    expect((screen.getByRole("button", { name: /Plan sync/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    cleanup();
    await renderTab("routes", [
      { source: source({ ok: false, errorWord: "unreachable" }), rows: [] },
    ]);
    expect((screen.getByRole("button", { name: /Plan sync/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("edge could not be reached.")).toBeTruthy();
    expect(screen.getByText("Its rows are unknown.")).toBeTruthy();
  });

  it("says Already in sync when the server refuses a plan with nothing to do", async () => {
    const { ApiError } = await import("../app/lib/api");
    createNetworkPlan.mockRejectedValue(new ApiError("up to date", 409, "routes.up_to_date"));
    await renderTab("routes", groups);
    await userEvent.click(screen.getByRole("button", { name: "Plan sync of edge" }));
    await screen.findByText("Already in sync");
  });

  it("shows the sign-in card when signed out", () => {
    render(
      <MemoryRouter>
        <NetworkTabPage kind="routes" loaderData={SIGNED_OUT} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("DNS records tab", () => {
  it("lists records with their type and an unmanaged one that is never touched", async () => {
    await renderTab("records", [
      {
        source: source({ instance: "lan", kind: "dns", service: "dns" }),
        rows: [
          {
            name: "wiki.example.internal",
            type: "A",
            state: "missing",
            declared: "192.0.2.30",
            live: null,
          },
          {
            name: "printer.example.internal",
            type: "A",
            state: "unmanaged",
            declared: null,
            live: "192.0.2.77",
          },
        ],
      },
    ]);
    const table = screen.getByRole("table", { name: "DNS records of lan" });
    expect(within(table).getByText("missing")).toBeTruthy();
    expect(within(table).getByText("unmanaged")).toBeTruthy();
    expect(within(table).getByText("192.0.2.77")).toBeTruthy();
  });
});

describe("network.out-of-sync evidence body", () => {
  it("lists the rows that differ on the instance", async () => {
    getNetworkRoutes.mockResolvedValue({
      rows: [route("shop", "changed"), route("docs", "in-sync")],
      sources: [source()],
    });
    const Body = evidenceBodyFor("network.out-of-sync");
    expect(Body).not.toBeNull();
    if (!Body) return;
    render(
      <Body item={{ ...PLAN_ITEM, kind: "network.out-of-sync", id: "network.out-of-sync:edge" }} />,
    );
    const list = await screen.findByRole("list", { name: "Out of sync routes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText("shop")).toBeTruthy();
  });

  it("falls back to DNS records when the id names a DNS instance", async () => {
    getNetworkRoutes.mockResolvedValue({ rows: [], sources: [] });
    getNetworkRecords.mockResolvedValue({
      rows: [
        { name: "wiki.example.internal", type: "A", state: "missing", declared: "x", live: null },
      ],
      sources: [source({ instance: "lan", kind: "dns", service: "dns" })],
    });
    const Body = evidenceBodyFor("network.out-of-sync");
    if (!Body) throw new Error("no body");
    render(
      <Body item={{ ...PLAN_ITEM, kind: "network.out-of-sync", id: "network.out-of-sync:lan" }} />,
    );
    await screen.findByRole("list", { name: "Out of sync DNS records" });
  });
});
