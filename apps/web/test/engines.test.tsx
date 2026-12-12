// Spec 082: the tree group, the list (table and stacked rows), the Overview and the words the
// context engine screens use.
import type { EngineDetail, EngineSummary } from "@infra-plane/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineList } from "../app/components/engines/engine-list";
import { EngineOverview } from "../app/components/engines/engine-overview";
import { buildAssistContext } from "../app/lib/assist";
import {
  citationsText,
  engineAddress,
  latencyText,
  listLede,
  needsYouText,
  searchStatusText,
  tryFailureText,
  unreachableText,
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
  lastAnsweredAt: null,
  unreachable: null,
  runsOn: null,
  ...over,
});

// The Overview holds the Try a search card, which reads the CSRF token from the root loader, so
// it renders inside a data router.
const renderOverview = (d: EngineDetail) =>
  render(
    <RouterProvider
      router={createMemoryRouter([
        { id: "root", path: "/", element: <EngineOverview detail={d} /> },
      ])}
    />,
  );

describe("the Overview", () => {
  it("shows the facts, the glance and the capabilities table, one row per capability", () => {
    const { container } = renderOverview(detail());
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
    // 4 of 10 answers cite it: the line links to the tab (spec 084 D8)
    expect(within(glance).getByText(/cited in 40% of answers this week/)).toBeTruthy();
    expect(within(glance).getByRole("link", { name: "Retrieval" }).getAttribute("href")).toBe(
      "/estate/engines/notes/retrieval",
    );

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
    const { container } = renderOverview(
      detail({
        engine: engine({ lastSearch: null, state: "not-searched" }),
        latency: { medianMs: null, p95Ms: null, searches: 0 },
      }),
    );
    expect(screen.getByText("no search yet")).toBeTruthy();
    expect(screen.getByText("no answered search in 7 days")).toBeTruthy();
    // The unreachable banner is TASK-139.
    expect(container.textContent).not.toMatch(/https?:/);
  });
});

describe("the page frame", () => {
  it("has Overview, Retrieval, Health and Changes, in that order", () => {
    expect(ENTITY_TABS.engine.map((t) => [t.id, t.path])).toEqual([
      ["overview", ""],
      ["retrieval", "retrieval"],
      ["health", "health"],
      ["changes", "changes"],
    ]);
    expect(visibleTabs("engine", ["overview", "retrieval"]).map((t) => t.id)).toEqual([
      "overview",
      "retrieval",
    ]);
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

describe("Try a search", () => {
  const search = {
    hits: [
      {
        rank: 1,
        id: "runbook/restore",
        title: "Restore runbook",
        snippet: "Restores take ten minutes.",
      },
      { rank: 2, id: "runbook/backup", title: "Backup runbook", snippet: null },
    ],
    ms: 87,
    outcome: "ok",
    error: null,
  };
  const item = {
    item: {
      id: "runbook/restore",
      title: "Restore runbook",
      version: "v7",
      updatedAt: "2026-12-01T10:00:00.000Z",
      url: "https://wiki.example.internal/restore",
      content: "<b>Restore</b> steps\n1. Stop the VM.",
      truncated: true,
    },
    ms: 31,
    outcome: "ok",
    error: null,
  };
  const respond = (...bodies: unknown[]) => {
    const fetchMock = vi.fn();
    for (const b of bodies) {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(b), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  afterEach(() => vi.unstubAllGlobals());

  it("is the first section of the Overview, above the engine facts", () => {
    const { container } = renderOverview(detail());
    const slots = [...container.querySelectorAll("[data-slot]")].map((n) =>
      n.getAttribute("data-slot"),
    );
    expect(slots.indexOf("try-a-search")).toBe(0);
    expect(slots.indexOf("engine-facts")).toBeGreaterThan(0);
  });

  it("posts the query, lists hits with rank, id and version on fetch, and a status line", async () => {
    const fetchMock = respond(search);
    const { container } = renderOverview(detail());
    const field = screen.getByLabelText("Search notes");
    fireEvent.change(field, { target: { value: "  restore  " } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await waitFor(() => expect(container.querySelectorAll("[data-slot=hit-row]").length).toBe(2));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/engines/notes/search");
    expect(JSON.parse(init.body as string)).toEqual({ query: "restore" });
    const rows = container.querySelectorAll("[data-slot=hit-row]");
    expect(rows[0]?.textContent).toContain("Restore runbook");
    expect(rows[0]?.textContent).toContain("runbook/restore");
    expect(rows[0]?.textContent).toContain("on fetch");
    expect(screen.getByRole("status").textContent).toBe(
      "2 hits in 87 ms. In an answer these hits are fused with the other engines' results.",
    );
  });

  it("fetches a hit, shows its version and the text as plain quoted text, and a link", async () => {
    respond(search, item);
    const { container } = renderOverview(detail());
    const field = screen.getByLabelText("Search notes");
    fireEvent.change(field, { target: { value: "restore" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await screen.findByLabelText("Fetch Restore runbook");
    fireEvent.click(screen.getByLabelText("Fetch Restore runbook"));
    const panel = await waitFor(() => {
      const el = container.querySelector("[data-slot=fetched-item]");
      if (!el) throw new Error("not yet");
      return el as HTMLElement;
    });
    // the text is text: no element was made from the markup in it
    expect(panel.querySelector("blockquote pre")?.textContent).toContain("<b>Restore</b> steps");
    expect(panel.querySelector("blockquote b")).toBeNull();
    expect(within(panel).getByText("Cut to the length an answer quotes.")).toBeTruthy();
    expect(
      within(panel).getByRole("link", { name: "Open the original" }).getAttribute("href"),
    ).toBe("https://wiki.example.internal/restore");
    const row = container.querySelector("[data-hit='runbook/restore']") as HTMLElement;
    expect(row.textContent).toContain("v7");
  });

  it("reads gone for a null item", async () => {
    respond(search, { item: null, ms: 5, outcome: "ok", error: null });
    renderOverview(detail());
    const field = screen.getByLabelText("Search notes");
    fireEvent.change(field, { target: { value: "restore" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    fireEvent.click(await screen.findByLabelText("Fetch Restore runbook"));
    expect(await screen.findByText("Gone: the engine no longer has this item.")).toBeTruthy();
  });

  it("says a timeout and a failure in the card's words", async () => {
    respond({ hits: [], ms: 3000, outcome: "timed-out", error: "deadline" });
    renderOverview(detail());
    const field = screen.getByLabelText("Search notes");
    fireEvent.change(field, { target: { value: "x" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(await screen.findByText("Did not answer in time (3000 ms)")).toBeTruthy();
    cleanup();
    respond({ hits: [], ms: 12, outcome: "failed", error: "unreachable" });
    renderOverview(detail());
    const f2 = screen.getByLabelText("Search notes");
    fireEvent.change(f2, { target: { value: "x" } });
    fireEvent.submit(f2.closest("form") as HTMLFormElement);
    expect(await screen.findByText("Failed after 12 ms: unreachable")).toBeTruthy();
  });

  it("disables the field and says when an unreachable engine last answered", () => {
    renderOverview(
      detail({
        engine: { ...notes, state: "unreachable" },
        lastAnsweredAt: "2026-12-12T10:00:00.000Z",
      }),
    );
    expect((screen.getByLabelText("Search notes") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Search" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      screen.getByText(/^This engine is unreachable\. It last answered .* ago\.$/),
    ).toBeTruthy();
  });

  it("says it has not answered when no ok search is recorded", () => {
    renderOverview(detail({ engine: { ...notes, state: "unreachable" }, lastAnsweredAt: null }));
    expect(
      screen.getByText(
        "This engine is unreachable. It has not answered since infra-plane started recording.",
      ),
    ).toBeTruthy();
  });

  it("words: counts, failure and unreachable", () => {
    expect(searchStatusText(0, 4)).toMatch(/^No hits in 4 ms\./);
    expect(searchStatusText(1, 4)).toMatch(/^1 hit in 4 ms\./);
    expect(tryFailureText("failed", 9, null)).toBe("Failed after 9 ms: error");
    expect(unreachableText(null, 0)).toContain("has not answered");
  });
});
