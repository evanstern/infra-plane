// Spec 055 T010: the Dependencies tab on stack and service pages. Registered through
// entity-tabs.ts, shown only when the entity has an edge, rows tagged Discovered or Declared.
import type { DependenciesResponse } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DependenciesTab } from "../app/components/dependencies-tab";
import { hasDependencyEdges, loadDependenciesOrNull } from "../app/lib/dependencies";
import { ENTITY_TABS } from "../app/lib/entity-tabs";
import { serviceTabs } from "../app/lib/services";
import ServiceDependenciesTab, {
  clientLoader as serviceLoader,
} from "../app/routes/estate.services.$service.dependencies";
import { clientLoader as stackLoader } from "../app/routes/estate.stacks.$stack.dependencies";

const getDependencies = vi.fn();
const getServices = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getDependencies: (...a: unknown[]) => getDependencies(...a),
  getServices: (...a: unknown[]) => getServices(...a),
}));

beforeEach(() => {
  getDependencies.mockReset();
  getServices.mockReset();
});
afterEach(cleanup);

const SHOP = "stack:docker-example-01/shop";
const PROXY = "stack:docker-example-01/proxy";

const response = (over: Partial<DependenciesResponse> = {}): DependenciesResponse => ({
  entity: SHOP,
  needs: [
    {
      from: SHOP,
      to: PROXY,
      relation: "mounts-volume",
      origin: "discovered",
      via: "shared-assets",
    },
    {
      from: SHOP,
      to: "host:docker-example-01",
      relation: "runs-on",
      origin: "discovered",
      via: null,
    },
  ],
  neededBy: [
    {
      from: PROXY,
      to: SHOP,
      relation: "mounts-volume",
      origin: "discovered",
      via: "shared-assets",
    },
  ],
  missing: [],
  ...over,
});

describe("tab registration", () => {
  it("puts Dependencies after Changes on stack and service", () => {
    for (const kind of ["stack", "service"] as const) {
      const ids = ENTITY_TABS[kind].map((t) => t.id);
      expect(ids.indexOf("dependencies")).toBe(ids.indexOf("changes") + 1);
      expect(ENTITY_TABS[kind].find((t) => t.id === "dependencies")?.path).toBe("dependencies");
    }
  });

  it("the service tab list holds dependencies only when asked", () => {
    const base = { backups: false, health: false, logs: false, docs: false };
    expect(serviceTabs(base)).toEqual(["overview", "changes"]);
    expect(serviceTabs({ ...base, dependencies: true })).toEqual([
      "overview",
      "changes",
      "dependencies",
    ]);
  });
});

describe("hasDependencyEdges and the layout read", () => {
  it("is false for no edges", () => {
    expect(hasDependencyEdges(response({ needs: [], neededBy: [] }))).toBe(false);
    expect(hasDependencyEdges(null)).toBe(false);
    expect(hasDependencyEdges(response())).toBe(true);
  });

  it("a failed read is null, so the tab stays hidden", async () => {
    getDependencies.mockRejectedValue(new Error("boom"));
    expect(await loadDependenciesOrNull(SHOP)).toBeNull();
  });
});

describe("tab loaders", () => {
  it("ask for their own entity key", async () => {
    getDependencies.mockResolvedValue(response());
    getServices.mockResolvedValue({ entries: [] });
    await stackLoader({ params: { stack: "docker-example-01/shop" } } as never);
    expect(getDependencies).toHaveBeenLastCalledWith(SHOP);
    await serviceLoader({ params: { service: "shop" } } as never);
    expect(getDependencies).toHaveBeenLastCalledWith("service:shop");
  });
});

const renderBody = (data: DependenciesResponse, known: string[] | null) =>
  render(
    <MemoryRouter>
      <DependenciesTab response={data} knownServices={known} />
    </MemoryRouter>,
  );

describe("DependenciesTab", () => {
  it("lists Needs and Needed by, each row a link, a relation and a Discovered tag", () => {
    renderBody(response(), null);
    const needs = screen.getByRole("table", { name: "Needs" });
    const rows = within(needs).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    const first = rows[0] as HTMLElement;
    const link = within(first).getByRole("link");
    expect(link.getAttribute("href")).toBe("/estate/stacks/docker-example-01%2Fproxy");
    expect(within(first).getByText("mounts volume shared-assets")).toBeTruthy();
    expect(within(first).getByText("Discovered")).toBeTruthy();
    // A runtime host has no page: text, not a link.
    expect((rows[1] as HTMLElement).querySelector("a")).toBeNull();
    const by = screen.getByRole("table", { name: "Needed by" });
    expect(within(by).getAllByRole("row")).toHaveLength(2);
  });

  it("tags a declared link and keeps the label", () => {
    renderBody(
      response({
        entity: "service:proxy",
        needs: [
          {
            from: "service:proxy",
            to: "service:shop",
            relation: "depends-on",
            origin: "declared",
            via: "routes to",
          },
        ],
        neededBy: [],
      }),
      ["shop", "proxy"],
    );
    const row = within(screen.getByRole("table", { name: "Needs" })).getAllByRole(
      "row",
    )[1] as HTMLElement;
    expect(within(row).getByText("Declared")).toBeTruthy();
    expect(within(row).getByText("depends on routes to")).toBeTruthy();
    expect(within(row).queryByText("unknown service")).toBeNull();
  });

  it("marks a declared target the catalog does not list as an unknown service", () => {
    renderBody(
      response({
        entity: "service:proxy",
        needs: [
          {
            from: "service:proxy",
            to: "service:not-yet",
            relation: "depends-on",
            origin: "declared",
            via: "calls",
          },
        ],
        neededBy: [],
      }),
      ["shop", "proxy"],
    );
    expect(screen.getByText("unknown service")).toBeTruthy();
  });

  it("names a source that was missing", () => {
    renderBody(
      response({
        missing: [{ source: "runtime", reason: "The workload runtime is not configured." }],
      }),
      null,
    );
    expect(screen.getByText(/The workload runtime is not configured/)).toBeTruthy();
  });

  it("says Nothing in an empty section", () => {
    renderBody(response({ neededBy: [] }), null);
    expect(screen.getByText("Nothing needs this entity.")).toBeTruthy();
  });
});

const Page = ServiceDependenciesTab as unknown as (p: { loaderData: unknown }) => React.ReactNode;

describe("service tab page", () => {
  it("renders from loader data", () => {
    render(
      <MemoryRouter>
        <Page loaderData={{ response: response(), knownServices: null }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("table", { name: "Needs" })).toBeTruthy();
  });
});
