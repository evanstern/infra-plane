// Spec 132: the knowledge-graph service. Declared, catalog and search links, depth, engine edges,
// caps, the deadline, personal sources and the scope cut.
import type { DependencyGraphView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type ContextSourcePort,
  createKnowledgeGraphService,
  filterKnowledgeGraph,
  GateError,
  type KnowledgeGraphSourcePort,
  PortError,
  type SourceItem,
} from "../src/index.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const clock = () => NOW;

const ent = (key: string, kind: string, name: string) => ({ key, kind, name });
const edge = (from: string, to: string, relation: string, origin = "discovered") => ({
  from,
  to,
  relation,
  origin,
  via: null,
});

const graph = {
  entities: [
    ent("node:a", "node", "a"),
    ent("vm:101", "vm", "web"),
    ent("vm:102", "vm", "db"),
    ent("vm:103", "vm", "far"),
    ent("service:emby", "service", "emby"),
  ],
  edges: [
    edge("vm:101", "node:a", "runs-on"),
    edge("vm:102", "node:a", "runs-on"),
    edge("vm:103", "vm:102", "depends-on", "declared"),
  ],
  missing: [],
  readAt: NOW.toISOString(),
} as unknown as DependencyGraphView;

const deps = { graph: async () => graph };

interface Doc {
  id: string;
  title: string;
  content: string;
  /** Words (lowercase) a search must contain to hit. */
  words: string[];
}

const source = (
  name: string,
  docs: Doc[],
  caps: { personal?: boolean; kind?: "document" | "live" } = {},
  behaviour: { hang?: boolean; fail?: boolean } = {},
): ContextSourcePort & { searches: string[] } => {
  const searches: string[] = [];
  return {
    name,
    searches,
    capabilities: () => ({
      currentVersion: false,
      versionBasis: "exact",
      kind: caps.kind ?? "document",
      ...(caps.personal ? { personal: true } : {}),
    }),
    async search(query) {
      searches.push(query);
      if (behaviour.fail) throw new PortError("Unreachable", "down");
      if (behaviour.hang) await new Promise<void>((r) => setTimeout(r, 10_000).unref());
      const q = query.toLowerCase();
      return docs
        .filter((d) => d.words.some((w) => q.includes(w)))
        .map((d, i) => ({ id: d.id, title: d.title, snippet: null, rank: i + 1 }));
    },
    async fetch(id) {
      const d = docs.find((x) => x.id === id);
      if (!d) return null;
      const item: SourceItem = {
        id: d.id,
        title: d.title,
        content: d.content,
        ref: { locator: `${name}/${d.id}`, version: "v1", url: `https://example.internal/${d.id}` },
        updatedAt: NOW,
        kind: "document",
      };
      return item;
    },
    async currentVersion() {
      return { known: false, reason: "unsupported" };
    },
  };
};

const catalog = (entries: { name: string; docs: { title: string; ref: string }[] }[]) => ({
  list: async () => ({ entries, unreadable: [], readAt: NOW, unreachable: null }) as never,
});

describe("createKnowledgeGraphService", () => {
  it("returns the neighbourhood to the requested depth", async () => {
    const svc = createKnowledgeGraphService({ dependencies: deps, sources: [], clock });
    const two = await svc.view({ focus: "vm:103" });
    expect(two.entities.map((e) => e.key).sort()).toEqual(["node:a", "vm:102", "vm:103"]);
    const one = await svc.view({ focus: "vm:103", depth: 1 });
    expect(one.entities.map((e) => e.key).sort()).toEqual(["vm:102", "vm:103"]);
    expect(one.edges).toHaveLength(1);
    expect(one.depth).toBe(1);
    expect(one.focus).toBe("vm:103");
    expect(one.readAt).toBe(NOW.toISOString());
  });

  it("refuses a bad or unknown focus with the dependency codes", async () => {
    const svc = createKnowledgeGraphService({ dependencies: deps, sources: [], clock });
    await expect(svc.view({ focus: "bogus" })).rejects.toMatchObject({
      code: "dependencies.bad_entity",
    });
    await expect(svc.view({ focus: "vm:999" })).rejects.toBeInstanceOf(GateError);
    await expect(svc.view({ focus: "vm:999" })).rejects.toMatchObject({
      code: "dependencies.not_found",
    });
  });

  it("separates declared, catalog and search links", async () => {
    const docs = source("docs", [
      {
        id: "declares",
        title: "Declares",
        content: "---\nentities: [vm:101, node:a]\n---\nbody",
        words: ["vm:101"],
      },
      { id: "guess", title: "Guess", content: "mentions 101", words: ["web"] },
    ]);
    const svc = createKnowledgeGraphService({
      dependencies: deps,
      catalog: catalog([
        { name: "emby", docs: [{ title: "Emby", ref: "https://x.example/emby" }] },
      ]),
      sources: [docs],
      clock,
    });
    const view = await svc.view({ focus: "vm:101" });
    const byId = new Map(view.documents.map((d) => [d.id, d]));
    expect(byId.get("docs:declares")?.links).toEqual([
      { key: "vm:101", basis: "declared" },
      { key: "node:a", basis: "declared" },
    ]);
    expect(byId.get("docs:guess")?.links).toEqual([{ key: "vm:101", basis: "search" }]);
    // The catalog link is for a service outside the 2-step view: not drawn.
    expect(view.documents.some((d) => d.source === "catalog")).toBe(false);
    expect(docs.searches).toEqual(["vm:101", "web"]);

    const whole = await svc.view({});
    expect(whole.documents).toEqual([
      {
        id: "https://x.example/emby",
        source: "catalog",
        title: "Emby",
        url: "https://x.example/emby",
        links: [{ key: "service:emby", basis: "catalog" }],
      },
    ]);
  });

  it("never searches on a whole-estate read", async () => {
    const docs = source("docs", []);
    const svc = createKnowledgeGraphService({ dependencies: deps, sources: [docs], clock });
    await svc.view({});
    expect(docs.searches).toEqual([]);
  });

  it("hints=false drops guesses but keeps declared links", async () => {
    const docs = source("docs", [
      { id: "d", title: "D", content: "---\nentities: [vm:101]\n---\n", words: ["vm:101"] },
      { id: "g", title: "G", content: "no front matter", words: ["vm:101"] },
    ]);
    const svc = createKnowledgeGraphService({ dependencies: deps, sources: [docs], clock });
    const view = await svc.view({ focus: "vm:101", hints: false });
    expect(view.documents.map((d) => d.id)).toEqual(["docs:d"]);
  });

  it("merges a catalog link and a declared link to one document, declared winning", async () => {
    const docs = source("akashic", [
      {
        id: "n1",
        title: "Emby notes",
        content: "---\nentities: [service:emby]\n---\n",
        words: ["emby"],
      },
    ]);
    const svc = createKnowledgeGraphService({
      dependencies: deps,
      catalog: catalog([{ name: "emby", docs: [{ title: "Emby", ref: "akashic:n1" }] }]),
      sources: [docs],
      clock,
    });
    const view = await svc.view({ focus: "service:emby" });
    expect(view.documents).toHaveLength(1);
    expect(view.documents[0]?.links).toEqual([{ key: "service:emby", basis: "declared" }]);
  });

  it("skips personal and live sources", async () => {
    const personal = source("notes", [], { personal: true });
    const live = source("hypervisor", [], { kind: "live" });
    const svc = createKnowledgeGraphService({
      dependencies: deps,
      sources: [personal, live],
      clock,
    });
    await svc.view({ focus: "vm:101" });
    expect(personal.searches).toEqual([]);
    expect(live.searches).toEqual([]);
  });

  it("names a source that fails and one that runs out of time, and keeps the others", async () => {
    const good = source("good", [
      { id: "d", title: "D", content: "---\nentities: [vm:101]\n---\n", words: ["vm:101"] },
    ]);
    const down = source("down", [], {}, { fail: true });
    const slow = source("slow", [], {}, { hang: true });
    const svc = createKnowledgeGraphService({
      dependencies: deps,
      sources: [good, down, slow],
      clock,
      deadlineMs: 40,
    });
    const view = await svc.view({ focus: "vm:101" });
    expect(view.documents.map((d) => d.id)).toEqual(["good:d"]);
    expect([...view.skipped].sort()).toEqual(["down", "slow"]);
  });

  it("adds an engine's edges between known entities, once, and names the engine", async () => {
    const engine: KnowledgeGraphSourcePort = {
      name: "engine-x",
      async edges() {
        return [
          { from: "vm:101", to: "vm:102", relation: "depends-on", via: "reads" },
          { from: "vm:101", to: "node:a", relation: "runs-on", via: null },
          { from: "vm:101", to: "vm:555", relation: "depends-on", via: null },
        ];
      },
    };
    const svc = createKnowledgeGraphService({ dependencies: deps, sources: [], engine, clock });
    const view = await svc.view({ focus: "vm:101", depth: 1 });
    const engineEdges = view.edges.filter((e) => e.origin === "engine");
    expect(engineEdges).toEqual([
      {
        from: "vm:101",
        to: "vm:102",
        relation: "depends-on",
        origin: "engine",
        via: "reads",
        engine: "engine-x",
      },
    ]);
    // The runs-on edge repeats a dependency edge and vm:555 is unknown: both are not added again.
    expect(view.edges).toHaveLength(3);
  });

  it("names an engine that fails and still answers", async () => {
    const engine: KnowledgeGraphSourcePort = {
      name: "engine-x",
      async edges() {
        throw new PortError("Unreachable", "down");
      },
    };
    const svc = createKnowledgeGraphService({ dependencies: deps, sources: [], engine, clock });
    const view = await svc.view({ focus: "vm:101" });
    expect(view.skipped).toEqual(["engine-x"]);
    expect(view.entities.length).toBeGreaterThan(0);
  });

  it("caps entities and counts what it cut", async () => {
    const many = {
      entities: Array.from({ length: 230 }, (_, i) => ent(`vm:${i + 1}`, "vm", `vm${i + 1}`)),
      edges: [],
      missing: [],
      readAt: NOW.toISOString(),
    } as unknown as DependencyGraphView;
    const svc = createKnowledgeGraphService({
      dependencies: { graph: async () => many },
      sources: [],
      clock,
    });
    const view = await svc.view({});
    expect(view.entities).toHaveLength(200);
    expect(view.truncated).toEqual({ entities: 30, documents: 0 });
  });

  it("caps documents and counts what it cut", async () => {
    const entities = Array.from({ length: 130 }, (_, i) =>
      ent(`service:s${i}`, "service", `s${i}`),
    );
    const svc = createKnowledgeGraphService({
      dependencies: {
        graph: async () =>
          ({
            entities,
            edges: [],
            missing: [],
            readAt: NOW.toISOString(),
          }) as unknown as DependencyGraphView,
      },
      catalog: catalog(
        entities.map((_e, i) => ({
          name: `s${i}`,
          docs: [{ title: `Doc ${i}`, ref: `https://x.example/${i}` }],
        })),
      ),
      sources: [],
      clock,
    });
    const view = await svc.view({});
    expect(view.documents).toHaveLength(100);
    expect(view.truncated).toEqual({ entities: 0, documents: 30 });
  });
});

describe("filterKnowledgeGraph", () => {
  it("drops unreadable entities, their edges, and documents with no readable link", async () => {
    const view = {
      entities: [ent("vm:1", "vm", "a"), ent("vm:2", "vm", "b")],
      edges: [edge("vm:1", "vm:2", "depends-on")],
      documents: [
        {
          id: "x",
          links: [
            { key: "vm:1", basis: "declared" },
            { key: "vm:2", basis: "search" },
          ],
        },
        { id: "y", links: [{ key: "vm:2", basis: "declared" }] },
      ],
    };
    const out = await filterKnowledgeGraph(view, async (k) => k === "vm:1");
    expect(out.entities.map((e) => e.key)).toEqual(["vm:1"]);
    expect(out.edges).toEqual([]);
    expect(out.documents).toEqual([{ id: "x", links: [{ key: "vm:1", basis: "declared" }] }]);
  });
});
