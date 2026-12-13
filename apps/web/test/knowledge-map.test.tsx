// Spec 132: /estate/map in Documents mode. One focus, its neighbours, declared and guessed
// documents; clicking an entity refocuses; guesses can be hidden; "Open in map" on entity pages.
import type { DependencyGraphView, KnowledgeGraphView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnowledgeMap } from "../app/components/knowledge-map";
import { EntityFrame } from "../app/components/shell/entity-frame";
import { layoutKnowledge, visibleDocuments } from "../app/lib/knowledge-map";
import MapPage from "../app/routes/estate.map";

const getKnowledgeGraph = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getKnowledgeGraph: (...a: unknown[]) => getKnowledgeGraph(...a),
  getBlastRadius: () => new Promise(() => {}),
}));

beforeEach(() => {
  getKnowledgeGraph.mockReset();
});
afterEach(cleanup);

const e = (key: string, kind: string, name: string) => ({ key, kind, name });

const graph = {
  entities: [e("node:a", "node", "a"), e("vm:101", "vm", "web"), e("vm:102", "vm", "db")],
  edges: [],
  missing: [],
  readAt: "2026-12-12T10:00:00.000Z",
} as unknown as DependencyGraphView;

const view = (over: Partial<KnowledgeGraphView> = {}): KnowledgeGraphView =>
  ({
    focus: "vm:101",
    depth: 2,
    entities: [e("node:a", "node", "a"), e("vm:101", "vm", "web"), e("vm:102", "vm", "db")],
    edges: [
      {
        from: "vm:101",
        to: "node:a",
        relation: "runs-on",
        origin: "discovered",
        via: null,
        engine: null,
      },
      {
        from: "vm:101",
        to: "vm:102",
        relation: "depends-on",
        origin: "engine",
        via: "reads",
        engine: "docs-graph",
      },
    ],
    documents: [
      {
        id: "docs:notes",
        source: "docs",
        title: "Web notes",
        url: "https://example.internal/docs/notes",
        links: [{ key: "vm:101", basis: "declared" }],
      },
      {
        id: "docs:rack",
        source: "docs",
        title: "Rack notes",
        url: "https://example.internal/docs/rack",
        links: [{ key: "vm:101", basis: "search" }],
      },
      {
        id: "akashic:n1",
        source: "akashic",
        title: "Akashic page",
        url: null,
        links: [{ key: "vm:101", basis: "catalog" }],
      },
    ],
    missing: [],
    skipped: [],
    truncated: { entities: 0, documents: 0 },
    readAt: "2026-12-12T10:00:00.000Z",
    ...over,
  }) as KnowledgeGraphView;

const renderMap = (path = "/estate/map?focus=vm:101") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <KnowledgeMap graph={graph} />
    </MemoryRouter>,
  );

describe("layoutKnowledge", () => {
  it("keeps a focus with no edge, adds a documents column and dashes guesses", () => {
    const lone = view({ edges: [], entities: [e("vm:101", "vm", "web")] });
    const l = layoutKnowledge(lone, true);
    expect(l.columns.flatMap((c) => c.entities.map((x) => x.key))).toEqual(["vm:101"]);
    expect(l.documents.map((d) => d.id)).toEqual(["docs:notes", "docs:rack", "akashic:n1"]);
    const byDoc = new Map(l.docLines.map((x) => [x.doc, x]));
    expect(byDoc.get("docs:notes")?.dashed).toBe(false);
    expect(byDoc.get("akashic:n1")?.dashed).toBe(false);
    expect(byDoc.get("docs:rack")?.dashed).toBe(true);
    expect(l.docX).toBeGreaterThan(0);
  });

  it("drops guesses when asked, and a document with nothing left", () => {
    const l = layoutKnowledge(view(), false);
    expect(l.documents.map((d) => d.id)).toEqual(["docs:notes", "akashic:n1"]);
    expect(l.docLines.some((x) => x.basis === "search")).toBe(false);
    expect(visibleDocuments(view().documents, true)).toHaveLength(3);
  });

  it("marks engine edges", () => {
    const l = layoutKnowledge(view(), true);
    expect(l.lines.filter((x) => x.engine === "docs-graph")).toHaveLength(1);
  });
});

describe("KnowledgeMap", () => {
  it("reads the focus from the address and draws entities and documents", async () => {
    getKnowledgeGraph.mockResolvedValue(view());
    renderMap();
    await waitFor(() => expect(document.querySelector('[data-doc="docs:notes"]')).toBeTruthy());
    expect(getKnowledgeGraph).toHaveBeenCalledWith({ focus: "vm:101", depth: 2, hints: true });
    const notes = document.querySelector('[data-doc="docs:notes"]');
    expect(notes?.getAttribute("href")).toBe("https://example.internal/docs/notes");
    expect(notes?.getAttribute("data-basis")).toBe("linked");
    const rack = document.querySelector('[data-doc="docs:rack"]');
    expect(rack?.getAttribute("data-basis")).toBe("search");
    // A document with no address opens the entity's Docs tab.
    expect(document.querySelector('[data-doc="akashic:n1"]')?.getAttribute("href")).toBe(
      "/estate/vms/101/docs",
    );
    const focusButton = document.querySelector('button[data-key="vm:101"]');
    expect(focusButton?.getAttribute("aria-pressed")).toBe("true");
  });

  it("toggling Show guesses hides the dashed documents without another read", async () => {
    getKnowledgeGraph.mockResolvedValue(view());
    renderMap();
    await waitFor(() => expect(document.querySelector('[data-doc="docs:rack"]')).toBeTruthy());
    await userEvent.click(screen.getByLabelText("Show guesses"));
    expect(document.querySelector('[data-doc="docs:rack"]')).toBeNull();
    expect(document.querySelector('[data-doc="docs:notes"]')).toBeTruthy();
    expect(getKnowledgeGraph).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByLabelText("Show guesses"));
    expect(document.querySelector('[data-doc="docs:rack"]')).toBeTruthy();
  });

  it("clicking an entity refocuses on it", async () => {
    getKnowledgeGraph.mockResolvedValue(view());
    renderMap();
    await waitFor(() => expect(document.querySelector('button[data-key="vm:102"]')).toBeTruthy());
    await userEvent.click(document.querySelector('button[data-key="vm:102"]') as HTMLElement);
    await waitFor(() =>
      expect(getKnowledgeGraph).toHaveBeenLastCalledWith({
        focus: "vm:102",
        depth: 2,
        hints: true,
      }),
    );
  });

  it("depth 1 asks for one step", async () => {
    getKnowledgeGraph.mockResolvedValue(view({ depth: 1 }));
    renderMap("/estate/map?focus=vm:101&depth=1");
    await waitFor(() =>
      expect(getKnowledgeGraph).toHaveBeenCalledWith({ focus: "vm:101", depth: 1, hints: true }),
    );
  });

  it("names a source that was skipped and shows a read failure", async () => {
    getKnowledgeGraph.mockResolvedValue(view({ skipped: ["akashic"] }));
    renderMap();
    await screen.findByText(/Not read in time or unavailable: akashic/);
    cleanup();
    getKnowledgeGraph.mockRejectedValue(new Error("That entity is not in the dependency graph."));
    renderMap();
    expect((await screen.findByRole("alert")).textContent).toContain("not in the dependency graph");
  });
});

describe("the map page", () => {
  const Page = MapPage as unknown as (p: { loaderData: unknown }) => React.ReactNode;

  it("opens the Documents mode from the toggle and returns with the focus selected", async () => {
    getKnowledgeGraph.mockResolvedValue(view());
    render(
      <MemoryRouter initialEntries={["/estate/map?entity=vm:101"]}>
        <Page loaderData={graph} />
      </MemoryRouter>,
    );
    const mode = within(screen.getByRole("group", { name: "Map mode" }));
    await userEvent.click(mode.getByRole("button", { name: "Documents" }));
    await waitFor(() =>
      expect(getKnowledgeGraph).toHaveBeenCalledWith({ focus: "vm:101", depth: 2, hints: true }),
    );
    await userEvent.click(mode.getByRole("button", { name: "Dependencies" }));
    expect(screen.queryByText("Show guesses")).toBeNull();
  });
});

describe("Open in map", () => {
  it("links an entity page's header to the map focused on it", () => {
    render(
      <MemoryRouter initialEntries={["/estate/vms/101"]}>
        <EntityFrame
          kind="vm"
          base="/estate/vms/101"
          shown={["overview"]}
          breadcrumb={[{ label: "Estate", to: "/estate" }]}
          name="web"
          mapKey="vm:101"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Open in map" }).getAttribute("href")).toBe(
      "/estate/map?focus=vm%3A101",
    );
  });
});
