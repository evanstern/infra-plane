// Spec 055 T008: GET /api/dependencies, /api/blast-radius and /api/map, the plan's stored blast
// radius, and the two MCP tools over the real app, the demo runtime and the demo catalog.
// Placeholders only; fake adapters only.
import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import type {
  BlastRadiusView,
  DependenciesResponse,
  DependencyGraphView,
} from "@infra-plane/contracts";
import { createCatalogService, createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie: string;
let csrf: string;
let secret: string;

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
  h = await startHarness({ runtime, catalog });
  await h.inventory.refreshNow();
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const made = await api("POST", "/api/agent-keys", { name: "deps-test" });
  secret = ((await made.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

const api = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const enc = encodeURIComponent;
const SHOP = "stack:docker-example-01/shop";
const PROXY = "stack:docker-example-01/proxy";

describe("GET /api/dependencies", () => {
  it("lists what a VM needs and what needs it", async () => {
    const res = await api("GET", `/api/dependencies?entity=${enc("vm:9001")}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as DependenciesResponse;
    expect(body.entity).toBe("vm:9001");
    expect(body.needs.map((e) => e.relation)).toEqual(["runs-on"]);
    expect(body.needs[0]?.to.startsWith("node:")).toBe(true);
    expect(body.neededBy.map((e) => e.from)).toContain("host:docker-example-01");
    expect(body.missing).toEqual([]);
  });

  it("lists the other stack under Needs and Needed by for a shared volume and network", async () => {
    const res = await api("GET", `/api/dependencies?entity=${enc(SHOP)}`);
    const body = (await res.json()) as DependenciesResponse;
    for (const side of [body.needs, body.neededBy]) {
      const other = side.filter((e) => e.relation === "mounts-volume");
      expect(other.map((e) => e.via)).toEqual(["shared_assets"]);
      expect(side.some((e) => e.relation === "joins-network" && e.via === "edge")).toBe(true);
    }
    expect(body.needs.find((e) => e.to === PROXY)?.origin).toBe("discovered");
  });

  it("shows a declared link on both services", async () => {
    const proxy = (await (
      await api("GET", `/api/dependencies?entity=${enc("service:proxy")}`)
    ).json()) as DependenciesResponse;
    expect(proxy.needs).toContainEqual({
      from: "service:proxy",
      to: "service:shop",
      relation: "depends-on",
      origin: "declared",
      via: "routes to",
    });
    const shop = (await (
      await api("GET", `/api/dependencies?entity=${enc("service:shop")}`)
    ).json()) as DependenciesResponse;
    expect(shop.neededBy.map((e) => e.from)).toContain("service:proxy");
  });

  it("answers 400 dependencies.bad_entity, 404 dependencies.not_found and 400 bad-input", async () => {
    const bad = await api("GET", "/api/dependencies?entity=nonsense");
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe(
      "dependencies.bad_entity",
    );
    const none = await api("GET", `/api/dependencies?entity=${enc("vm:424242")}`);
    expect(none.status).toBe(404);
    expect(((await none.json()) as { error: { code: string } }).error.code).toBe(
      "dependencies.not_found",
    );
    const missing = await api("GET", "/api/dependencies");
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("bad-input");
  });

  it("needs a session and audits each read", async () => {
    const anon = await h.app.request(`/api/dependencies?entity=${enc("vm:9001")}`);
    expect(anon.status).toBe(401);
    await api("GET", `/api/dependencies?entity=${enc("vm:9001")}`);
    const last = (await h.audits()).filter((a) => a.tool === "dependencies.get").at(-1);
    expect(last?.outcome).toBe("succeeded");
    expect(last?.target).toEqual({ entity: "vm:9001" });
  });
});

describe("GET /api/blast-radius", () => {
  const radius = async (query: string) =>
    (await (await api("GET", `/api/blast-radius?${query}`)).json()) as BlastRadiusView;

  it("lists the host, stacks, workloads and services of a rebooted VM", async () => {
    const r = await radius(`entity=${enc("vm:9001")}&action=vm.reboot`);
    expect(r.effect).toBe("unavailable");
    const keys = r.entries.map((e) => e.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "host:docker-example-01",
        SHOP,
        PROXY,
        "workload:docker-example-01/demo-shop-web",
        "service:shop",
        "service:proxy",
      ]),
    );
    // The other VM's host is not touched.
    expect(keys).not.toContain("host:docker-example-02");
    expect(r.untouched).toBeGreaterThan(0);
    expect(r.complete).toBe(true);
  });

  it("defaults to unavailable, stops for shutdown, and is empty for a snapshot", async () => {
    expect((await radius(`entity=${enc("vm:9001")}`)).effect).toBe("unavailable");
    expect((await radius(`entity=${enc("vm:9001")}&action=vm.shutdown`)).effect).toBe("stopped");
    const none = await radius(`entity=${enc("vm:9001")}&action=snapshot.create`);
    expect(none.effect).toBe("none");
    expect(none.entries).toEqual([]);
  });

  it("refuses an unknown action and a bad key", async () => {
    const a = await api("GET", `/api/blast-radius?entity=${enc("vm:9001")}&action=vm.explode`);
    expect(a.status).toBe(400);
    const e = await api("GET", "/api/blast-radius?entity=nope");
    expect(e.status).toBe(400);
  });
});

describe("GET /api/map", () => {
  it("serves the whole graph", async () => {
    const res = await api("GET", "/api/map");
    expect(res.status).toBe(200);
    const g = (await res.json()) as DependencyGraphView;
    const kinds = new Set(g.entities.map((e) => e.kind));
    for (const k of ["node", "vm", "host", "stack", "workload", "service"]) {
      expect(kinds.has(k)).toBe(true);
    }
    expect(g.edges.some((e) => e.relation === "depends-on" && e.origin === "declared")).toBe(true);
    expect((await h.audits()).filter((a) => a.tool === "dependencies.map").at(-1)?.outcome).toBe(
      "succeeded",
    );
  });
});

describe("a plan stores its blast radius", () => {
  it("POST /api/plans carries it, GET returns the same, and it matches the live answer", async () => {
    const made = await api("POST", "/api/plans", { action: "vm.reboot", vmid: 9001 });
    expect(made.status).toBe(201);
    const plan = (await made.json()) as { id: string; blastRadius?: BlastRadiusView };
    expect(plan.blastRadius?.target).toBe("vm:9001");
    const again = (await (await api("GET", `/api/plans/${plan.id}`)).json()) as {
      blastRadius?: BlastRadiusView;
    };
    expect(again.blastRadius).toEqual(plan.blastRadius);
    const live = (await (
      await api("GET", `/api/blast-radius?entity=${enc("vm:9001")}&action=vm.reboot`)
    ).json()) as BlastRadiusView;
    expect(plan.blastRadius?.entries.map((e) => e.key)).toEqual(live.entries.map((e) => e.key));
  });

  it("a workload plan carries a radius of the services on its stack", async () => {
    const made = await api("POST", "/api/plans", {
      action: "workload.restart",
      host: "docker-example-01",
      workloadId: "demo-shop-web",
    });
    expect(made.status).toBe(201);
    const plan = (await made.json()) as { blastRadius?: BlastRadiusView };
    expect(plan.blastRadius?.entries.map((e) => e.key)).toEqual(["service:shop", "service:proxy"]);
  });
});

describe("MCP tools", () => {
  let rpcId = 0;
  const call = async (name: string, args: unknown) => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const out = (await res.json()) as {
      result?: { isError?: boolean; structuredContent?: Record<string, unknown> };
    };
    return { isError: out.result?.isError === true, data: out.result?.structuredContent ?? {} };
  };

  it("get_blast_radius answers what the route answers", async () => {
    const out = await call("get_blast_radius", { entity: "vm:9001", action: "vm.reboot" });
    expect(out.isError).toBe(false);
    const r = out.data as unknown as BlastRadiusView;
    expect(r.entries.map((e) => e.key)).toContain(SHOP);
  });

  it("get_dependencies refuses an unknown entity with its registry code", async () => {
    const out = await call("get_dependencies", { entity: "vm:424242" });
    expect(out.isError).toBe(true);
    const ok = await call("get_dependencies", { entity: SHOP });
    expect((ok.data as unknown as DependenciesResponse).neededBy.length).toBeGreaterThan(0);
  });
});
