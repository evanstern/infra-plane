// Spec 055 T012: /estate/map. Five fixed columns, solid lines for runs-on and placed-on, dashed
// for shared resources and declared links; selecting an entity highlights its blast radius.
import type { BlastRadiusView, DependencyGraphView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DependencyMap } from "../app/components/dependency-map";
import { assistIdFromMatches, buildAssistContext } from "../app/lib/assist";
import { layoutMap, MAP_COLUMNS } from "../app/lib/dependency-map";
import MapPage, { handle } from "../app/routes/estate.map";

const getBlastRadius = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getBlastRadius: (...a: unknown[]) => getBlastRadius(...a),
}));

beforeEach(() => getBlastRadius.mockReset());
afterEach(cleanup);

const e = (key: string, kind: string, name: string) => ({ key, kind, name });
const edge = (
  from: string,
  to: string,
  relation: string,
  origin = "discovered",
  via: string | null = null,
) => ({ from, to, relation, origin, via });

const graph = {
  entities: [
    e("node:pve-example", "node", "pve-example"),
    e("vm:9001", "vm", "web-vm"),
    e("vm:9002", "vm", "db-vm"),
    e("host:docker-example-01", "host", "docker-example-01"),
    e("stack:docker-example-01/shop", "stack", "shop"),
    e("stack:docker-example-01/proxy", "stack", "proxy"),
    e("workload:docker-example-01/web", "workload", "web-1"),
    e("service:shop", "service", "Shop"),
    e("service:lonely", "service", "Lonely"),
  ],
  edges: [
    edge("vm:9001", "node:pve-example", "runs-on"),
    edge("vm:9002", "node:pve-example", "runs-on"),
    edge("host:docker-example-01", "vm:9001", "runs-on"),
    edge("stack:docker-example-01/shop", "host:docker-example-01", "runs-on"),
    edge("stack:docker-example-01/proxy", "host:docker-example-01", "runs-on"),
    edge("workload:docker-example-01/web", "stack:docker-example-01/shop", "runs-on"),
    edge(
      "stack:docker-example-01/shop",
      "stack:docker-example-01/proxy",
      "mounts-volume",
      "discovered",
      "assets",
    ),
    edge(
      "stack:docker-example-01/proxy",
      "stack:docker-example-01/shop",
      "mounts-volume",
      "discovered",
      "assets",
    ),
    edge("service:shop", "stack:docker-example-01/shop", "placed-on", "declared"),
  ],
  missing: [],
  readAt: "2026-12-12T10:00:00.000Z",
} as unknown as DependencyGraphView;

describe("layoutMap", () => {
  it("has five columns in order", () => {
    expect(MAP_COLUMNS.map((c) => c.kind)).toEqual(["node", "vm", "host", "stack", "service"]);
  });

  it("puts each entity with an edge once in its column, sorted by parent then name", () => {
    const l = layoutMap(graph);
    const col = (k: string) => l.columns.find((c) => c.kind === k)?.entities.map((x) => x.key);
    expect(col("node")).toEqual(["node:pve-example"]);
    expect(col("vm")).toEqual(["vm:9002", "vm:9001"]);
    expect(col("stack")).toEqual(["stack:docker-example-01/proxy", "stack:docker-example-01/shop"]);
    expect(col("service")).toEqual(["service:shop"]);
    // No edge: left out. Workloads have no column.
    const all = l.columns.flatMap((c) => c.entities.map((x) => x.key));
    expect(all).not.toContain("service:lonely");
    expect(all).not.toContain("workload:docker-example-01/web");
    expect(new Set(all).size).toBe(all.length);
  });

  it("draws one line per pair: solid for placement, dashed for shared and declared", () => {
    const l = layoutMap(graph);
    const solid = l.lines.filter((x) => !x.dashed).map((x) => `${x.from}>${x.to}`);
    expect(solid).toContain("vm:9001>node:pve-example");
    expect(solid).toContain("service:shop>stack:docker-example-01/shop");
    const dashed = l.lines.filter((x) => x.dashed);
    expect(dashed).toHaveLength(1);
    expect(dashed[0]?.via).toBe("assets");
    // The workload edge has no column, so no line.
    expect(l.lines.some((x) => x.from.startsWith("workload:"))).toBe(false);
  });
});

const radius = (over: Partial<BlastRadiusView> = {}): BlastRadiusView =>
  ({
    target: "vm:9001",
    effect: "unavailable",
    entries: [
      {
        key: "host:docker-example-01",
        kind: "host",
        name: "docker-example-01",
        relation: "runs-on",
        via: null,
        hop: 1,
        sentence: "Unavailable while web-vm goes away.",
      },
      {
        key: "stack:docker-example-01/shop",
        kind: "stack",
        name: "shop",
        relation: "runs-on",
        via: null,
        hop: 2,
        sentence: "Unavailable while web-vm goes away.",
      },
    ],
    untouched: 5,
    truncated: false,
    complete: true,
    missing: [],
    computedAt: "2026-12-12T10:00:00.000Z",
    ...over,
  }) as BlastRadiusView;

const renderMap = (initialEntries = ["/estate/map"]) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <DependencyMap graph={graph} />
    </MemoryRouter>,
  );

describe("DependencyMap", () => {
  it("lists entities as focusable buttons in column order", () => {
    renderMap();
    const names = within(screen.getByRole("group", { name: "Dependency map" }))
      .getAllByRole("button")
      .map((b) => b.getAttribute("data-key"));
    expect(names[0]).toBe("node:pve-example");
    expect(names.indexOf("vm:9001")).toBeLessThan(names.indexOf("host:docker-example-01"));
    expect(names.indexOf("host:docker-example-01")).toBeLessThan(
      names.indexOf("stack:docker-example-01/shop"),
    );
    expect(names.indexOf("stack:docker-example-01/shop")).toBeLessThan(
      names.indexOf("service:shop"),
    );
  });

  it("selecting a VM highlights its blast radius, dims the rest and shows the same count", async () => {
    getBlastRadius.mockResolvedValue(radius());
    renderMap();
    const vm = screen
      .getByRole("group", { name: "Dependency map" })
      .querySelector('[data-key="vm:9001"]') as HTMLElement;
    vm.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(getBlastRadius).toHaveBeenCalledWith("vm:9001"));
    await screen.findByRole("heading", { name: "Blast radius: 2" });
    const map = screen.getByRole("group", { name: "Dependency map" });
    expect(vm.getAttribute("aria-pressed")).toBe("true");
    expect(
      map.querySelector('[data-key="host:docker-example-01"]')?.getAttribute("data-state"),
    ).toBe("affected");
    expect(
      map.querySelector('[data-key="stack:docker-example-01/shop"]')?.getAttribute("data-state"),
    ).toBe("affected");
    expect(map.querySelector('[data-key="vm:9002"]')?.getAttribute("data-state")).toBe("dimmed");
    expect(map.querySelectorAll('[data-state="affected"]')).toHaveLength(2);
  });

  it("says when the graph is empty", () => {
    render(
      <MemoryRouter>
        <DependencyMap graph={{ ...graph, entities: [], edges: [] }} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/No dependencies are known yet/)).toBeTruthy();
  });

  it("names a source that was missing", () => {
    render(
      <MemoryRouter>
        <DependencyMap
          graph={{
            ...graph,
            missing: [{ source: "runtime", reason: "The workload runtime is not configured." }],
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/The workload runtime is not configured/)).toBeTruthy();
  });

  it("offers the selected entity's Dependencies list for a narrow screen", async () => {
    getBlastRadius.mockResolvedValue(radius());
    renderMap(["/estate/map?entity=stack:docker-example-01/shop"]);
    const narrow = screen.getByTestId("map-narrow");
    expect(within(narrow).getByRole("table", { name: "Needs" })).toBeTruthy();
  });
});

describe("route", () => {
  it("declares a view and the estate.map assist profile", () => {
    expect((handle as { assist: string }).assist).toBe("estate.map");
    expect(typeof (handle as { view: unknown }).view).toBe("function");
    expect(assistIdFromMatches([{ handle }])).toBe("estate.map");
  });

  it("sends the selected entity as context, and drops a malformed one", () => {
    const ok = buildAssistContext({
      profileId: "estate.map",
      params: {},
      search: "?entity=vm:9001",
      selectedItemId: null,
    });
    expect(ok).toEqual({ profileId: "estate.map", context: { entity: "vm:9001" } });
    const bad = buildAssistContext({
      profileId: "estate.map",
      params: {},
      search: "?entity=nope",
      selectedItemId: null,
    });
    expect(bad).toEqual({ profileId: "estate.map", context: {} });
  });

  it("renders from loader data", () => {
    const Page = MapPage as unknown as (p: { loaderData: unknown }) => React.ReactNode;
    render(
      <MemoryRouter>
        <Page loaderData={graph} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Dependency map" })).toBeTruthy();
  });
});
