// Spec 082: the tree group, the list (table and stacked rows), the Overview and the words the
// context engine screens use.
import type { EngineDetail, EngineSummary } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { EngineList } from "../app/components/engines/engine-list";
import { EngineOverview } from "../app/components/engines/engine-overview";
import { buildAssistContext } from "../app/lib/assist";
import {
  citationsText,
  engineAddress,
  latencyText,
  listLede,
  needsYouText,
  versionsText,
} from "../app/lib/engines";
import { ENTITY_TABS, visibleTabs } from "../app/lib/entity-tabs";
import { entityHref } from "../app/lib/health";
import { buildEstateTree, topFlag } from "../app/lib/tree";
import { enginesView, engineView } from "../app/lib/views";

const engine = (over: Partial<EngineSummary> = {}): EngineSummary => ({
  name: "akashic",
  adapter: "akashic",
  personal: false,
  kind: "document",
  state: "reachable",
  lastSearch: { outcome: "ok", at: "2026-12-12T10:00:00.000Z", ms: 142 },
  versions: "exact",
  citations: { count: 12, answersCiting: 4, answers: 10 },
  needsYou: 0,
  ...over,
});

const notes = engine({
  name: "notes",
  adapter: "source-mcp",
  personal: true,
  state: "slow",
  versions: "as-indexed",
});
const wiki = engine({
  name: "wiki",
  adapter: "source-mcp",
  state: "unreachable",
  lastSearch: { outcome: "timed-out", at: "2026-12-12T10:00:00.000Z", ms: 3000 },
  versions: "unknown",
  citations: { count: 0, answersCiting: 0, answers: 0 },
  needsYou: 2,
});

const empty = { nodes: [], vms: [], confirmedAt: null, stale: false };
const treeOf = (engines: EngineSummary[]) =>
  buildEstateTree(empty, [], undefined, [], { entries: [], rows: [] }, [], [], engines);

afterEach(cleanup);

describe("the tree group", () => {
  it("has no group without engines", () => {
    expect(treeOf([]).children).toEqual([]);
  });

  it("lists one row per engine, personal marked, under a Context engines group", () => {
    const tree = treeOf([engine(), notes, wiki]);
    const group = tree.children.find((n) => n.id === "group:engines");
    expect(group?.name).toBe("Context engines");
    expect(group?.kind).toBe("group");
    expect(group?.children.map((n) => [n.kind, n.name, n.to, n.personal ?? false])).toEqual([
      ["engine", "akashic", "/estate/engines/akashic", false],
      ["engine", "notes", "/estate/engines/notes", true],
      ["engine", "wiki", "/estate/engines/wiki", false],
    ]);
  });

  it("flags unreachable and slow only; reachable and not searched are plain states", () => {
    expect(topFlag([{ family: "Engine", state: "reachable" }])).toBeNull();
    expect(topFlag([{ family: "Engine", state: "not-searched" }])).toBeNull();
    expect(topFlag([{ family: "Engine", state: "slow" }])?.state).toBe("slow");
    const tree = treeOf([engine(), notes, wiki]);
    const group = tree.children.find((n) => n.id === "group:engines");
    expect(group?.children.map((n) => n.flag?.state ?? null)).toEqual([
      null,
      "slow",
      "unreachable",
    ]);
    // The worst flag rises: unreachable (solid) outranks slow (mid).
    expect(group?.flag?.state).toBe("unreachable");
    expect(tree.flag?.state).toBe("unreachable");
  });

  it("sits after the Shares group", () => {
    const share = {
      key: "share:nas-a/media",
      instance: "nas-a",
      name: "media",
      capacity: "ok",
      mounts: [],
    } as never;
    const tree = buildEstateTree(
      empty,
      [],
      undefined,
      [],
      { entries: [], rows: [] },
      [share],
      [],
      [engine()],
    );
    expect(tree.children.map((n) => n.id)).toEqual(["group:shares", "group:engines"]);
  });
});

describe("the words", () => {
  it("writes versions, latency, citations and needs-you", () => {
    expect(versionsText("exact")).toBe("exact");
    expect(versionsText("as-indexed")).toBe("as indexed");
    expect(versionsText("unknown")).toBe("unknown");
    expect(latencyText(null)).toBe("-");
    expect(latencyText(engine().lastSearch)).toBe("142 ms");
    expect(latencyText(wiki.lastSearch)).toBe("no answer");
    expect(citationsText(engine().citations)).toBe("12 (40% of answers)");
    expect(citationsText(wiki.citations)).toBe("0");
    expect(needsYouText(0)).toBe("nothing");
    expect(needsYouText(1)).toBe("1 item");
    expect(needsYouText(3)).toBe("3 items");
    expect(listLede(3, 2)).toBe("3 engines, 2 adapters. Every question searches all of them.");
    expect(listLede(1, 1)).toBe("1 engine, 1 adapter. Every question searches all of them.");
  });

  it("addresses an engine by name, encoded", () => {
    expect(engineAddress("akashic")).toBe("/estate/engines/akashic");
    expect(engineAddress("a b")).toBe("/estate/engines/a%20b");
    expect(entityHref("engine:notes")).toBe("/estate/engines/notes");
  });
});

const renderList = (engines: EngineSummary[]) =>
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: "/", element: <EngineList engines={engines} /> }])}
    />,
  );

describe("the list", () => {
  it("shows a table row per engine with the seven columns", () => {
    const { container } = renderList([engine(), notes, wiki]);
    const table = container.querySelector("[data-view=table]") as HTMLElement;
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual([
      "Engine",
      "Adapter",
      "State",
      "Last search latency",
      "Versions",
      "Citations, 7 days",
      "Needs you",
    ]);
    const rows = table.querySelectorAll("[data-slot=engine-row]");
    expect(rows).toHaveLength(3);
    const cells = [...(rows[2] as HTMLElement).querySelectorAll("td")].map((c) => c.textContent);
    expect(cells).toEqual([
      "wiki",
      "source-mcp",
      "unreachable",
      "no answer",
      "unknown",
      "0",
      "2 items",
    ]);
    expect(within(rows[1] as HTMLElement).getByText("personal")).toBeTruthy();
    expect(
      within(rows[0] as HTMLElement)
        .getByRole("link", { name: "akashic" })
        .getAttribute("href"),
    ).toBe("/estate/engines/akashic");
  });

  it("is also in the page as stacked rows, each cell under its column label", () => {
    const { container } = renderList([engine(), wiki]);
    const stack = container.querySelector("[data-view=stack]") as HTMLElement;
    // The table is hidden from 0 to 700 px and the stack from 700 px up, by the nav breakpoint.
    expect((container.querySelector("[data-view=table]") as HTMLElement).className).toContain(
      "hidden nav:block",
    );
    expect(stack.className).toContain("nav:hidden");
    const cards = stack.querySelectorAll("[data-slot=engine-card]");
    expect(cards).toHaveLength(2);
    const labels = [...(cards[1] as HTMLElement).querySelectorAll("dt")].map((d) => d.textContent);
    expect(labels).toEqual([
      "Adapter",
      "State",
      "Last search latency",
      "Versions",
      "Citations, 7 days",
      "Needs you",
    ]);
    expect(within(cards[1] as HTMLElement).getByText("no answer")).toBeTruthy();
  });
});

const detail = (over: Partial<EngineDetail> = {}): EngineDetail => ({
  engine: notes,
  capabilities: [
    { id: "search", state: "reported", sentence: "Every question is searched here." },
    { id: "fetch", state: "reported", sentence: "A hit is fetched in full." },
    { id: "versions", state: "in-part", sentence: "Versions lag the index." },
  ],
  latency: { medianMs: 120, p95Ms: 480, searches: 9 },
  runsOn: null,
  ...over,
});

describe("the Overview", () => {
  it("shows the facts, the glance and the capabilities table, one row per capability", () => {
    const { container } = render(<EngineOverview detail={detail()} />);
    const facts = container.querySelector("[data-slot=engine-facts]") as HTMLElement;
    expect(within(facts).getByText("A label only: every question searches it.")).toBeTruthy();
    expect(within(facts).getByText("Reports versions: as indexed")).toBeTruthy();
    expect(within(facts).getByText(/median 120 ms, p95 480 ms/)).toBeTruthy();
    expect(
      within(facts).getByText("Outside the estate. infra-plane sees only its endpoint."),
    ).toBeTruthy();
    expect(within(facts).getByText(/answered, .*142 ms/)).toBeTruthy();

    const glance = container.querySelector("[data-slot=engine-glance]") as HTMLElement;
    expect(within(glance).getByText("This engine does not report its corpus.")).toBeTruthy();

    const rows = container.querySelectorAll("[data-slot=capability-row]");
    expect([...rows].map((r) => r.getAttribute("data-capability"))).toEqual([
      "search",
      "fetch",
      "versions",
    ]);
    expect(within(rows[2] as HTMLElement).getByText("in part")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("reported")).toBeTruthy();
    expect(screen.getByText(/capabilities\(\)/)).toBeTruthy();
  });

  it("says no search yet before one, and draws no section for what is not built", () => {
    const { container } = render(
      <EngineOverview
        detail={detail({
          engine: engine({ lastSearch: null, state: "not-searched" }),
          latency: { medianMs: null, p95Ms: null, searches: 0 },
        })}
      />,
    );
    expect(screen.getByText("no search yet")).toBeTruthy();
    expect(screen.getByText("no answered search in 7 days")).toBeTruthy();
    // Try a search is TASK-137 and the unreachable banner is TASK-139.
    expect(container.textContent).not.toMatch(/Try a search/i);
    expect(container.textContent).not.toMatch(/https?:/);
  });
});

describe("the page frame", () => {
  it("has only the Overview tab in this card", () => {
    expect(ENTITY_TABS.engine.map((t) => t.id)).toEqual(["overview"]);
    expect(visibleTabs("engine", ["overview", "retrieval"]).map((t) => t.id)).toEqual(["overview"]);
  });

  it("names the views and sends the engine's name to its assist profile", () => {
    const list = enginesView(undefined, { params: {}, ancestors: [] });
    expect(list).toMatchObject({ key: "estate:engines", kind: "engines" });
    const one = engineView(
      { detail: { engine: { name: "notes" } } },
      {
        params: { engine: "notes" },
        ancestors: [],
      },
    );
    expect(one).toMatchObject({ key: "engine:notes", kind: "engine", subject: "notes" });
    expect(
      buildAssistContext({
        profileId: "estate.engine",
        params: { engine: "notes" },
        search: "",
        selectedItemId: null,
      }),
    ).toEqual({ profileId: "estate.engine", context: { engine: "notes" } });
    expect(
      buildAssistContext({
        profileId: "estate.engines",
        params: {},
        search: "",
        selectedItemId: null,
      }),
    ).toEqual({ profileId: "estate.engines", context: {} });
  });
});

describe("the list page", () => {
  const renderPage = async (loaderData: { engines: EngineSummary[]; adapters: number }) => {
    const { default: EnginesPage } = await import("../app/routes/estate.engines");
    const router = createMemoryRouter([
      {
        path: "/",
        element: (
          <EnginesPage
            {...({ loaderData } as unknown as React.ComponentProps<typeof EnginesPage>)}
          />
        ),
      },
    ]);
    return render(<RouterProvider router={router} />);
  };

  it("says no context engine is configured and how to add one", async () => {
    const { container } = await renderPage({ engines: [], adapters: 0 });
    const empty = container.querySelector("[data-slot=engines-empty]") as HTMLElement;
    expect(empty.textContent).toContain("No context engine is configured");
    expect(empty.textContent).toContain("IP_MCP_SOURCES_FILE");
    expect(empty.textContent).toContain("IP_AKASHIC_URL");
    expect(empty.textContent).toContain("docs/mcp-sources.md");
    expect(container.querySelector("[data-view=table]")).toBeNull();
  });

  it("counts engines and adapters in the heading and lists the rows", async () => {
    const { container } = await renderPage({ engines: [engine(), notes, wiki], adapters: 2 });
    expect(
      screen.getByText("3 engines, 2 adapters. Every question searches all of them."),
    ).toBeTruthy();
    expect(container.querySelectorAll("[data-view=table] [data-slot=engine-row]")).toHaveLength(3);
  });
});
