// Spec 132: GET /api/knowledge-graph over the real app with the demo runtime, catalog, document
// source and knowledge-graph source. Placeholders only; fake adapters only.
import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import type { KnowledgeGraphView } from "@infra-plane/contracts";
import { createCatalogService, createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie: string;

beforeAll(async () => {
  const demo = createDemoRuntimes();
  const runtime = createRuntimeInventoryService(
    demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
    { clock: () => new Date() },
  );
  await runtime.refreshNow();
  const clock = () => new Date();
  const catalog = createCatalogService(
    createFileCatalog({ name: "demo", path: null, seed: demoCatalogEntries(), clock }),
    { clock },
  );
  h = await startHarness({
    runtime,
    catalog,
    configEnv: { IP_FAKE_SOURCE: "true", IP_KNOWLEDGE_GRAPH: "fake" },
  });
  await h.inventory.refreshNow();
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
});
afterAll(async () => {
  await h.close();
});

const get = (path: string) => h.app.request(path, { headers: { cookie: `ip_session=${cookie}` } });
const enc = encodeURIComponent;

describe("GET /api/knowledge-graph", () => {
  it("focuses a VM: its neighbours, the engine edge, a declared document and a guess", async () => {
    const res = await get(`/api/knowledge-graph?focus=${enc("vm:9001")}`);
    expect(res.status).toBe(200);
    const view = (await res.json()) as KnowledgeGraphView;
    expect(view.focus).toBe("vm:9001");
    expect(view.depth).toBe(2);
    const keys = view.entities.map((e) => e.key);
    expect(keys).toContain("vm:9001");
    expect(keys).toContain("vm:9002");
    expect(view.edges.find((e) => e.origin === "engine")).toMatchObject({
      from: "vm:9001",
      to: "vm:9002",
      engine: "docs-graph",
    });
    const declared = view.documents.find((d) => d.id === "docs:vm-9001-notes");
    expect(declared?.links).toContainEqual({ key: "vm:9001", basis: "declared" });
    const guess = view.documents.find((d) => d.id === "docs:rack-notes");
    expect(guess?.links).toEqual([{ key: "vm:9001", basis: "search" }]);
  });

  it("hints=false drops the guess; depth=1 narrows the view", async () => {
    const res = await get(`/api/knowledge-graph?focus=${enc("vm:9001")}&depth=1&hints=false`);
    const view = (await res.json()) as KnowledgeGraphView;
    expect(view.depth).toBe(1);
    expect(view.documents.map((d) => d.id)).toEqual(["docs:vm-9001-notes"]);
  });

  it("without focus shows catalog links only and searches nothing", async () => {
    const res = await get("/api/knowledge-graph");
    expect(res.status).toBe(200);
    const view = (await res.json()) as KnowledgeGraphView;
    expect(view.focus).toBeNull();
    expect(view.documents.every((d) => d.links.every((l) => l.basis === "catalog"))).toBe(true);
    expect(view.documents.map((d) => d.title)).toContain("Shop runbook");
  });

  it("refuses an unknown entity and bad input", async () => {
    const unknown = await get(`/api/knowledge-graph?focus=${enc("vm:424242")}`);
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
      "dependencies.not_found",
    );
    expect((await get("/api/knowledge-graph?focus=nonsense")).status).toBe(400);
    expect((await get(`/api/knowledge-graph?focus=${enc("vm:9001")}&depth=3`)).status).toBe(400);
    expect((await get(`/api/knowledge-graph?focus=${enc("vm:9001")}&hints=maybe`)).status).toBe(
      400,
    );
  });

  it("answers 401 without a session", async () => {
    expect((await h.app.request("/api/knowledge-graph")).status).toBe(401);
  });
});
