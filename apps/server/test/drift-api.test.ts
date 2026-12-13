// Spec 056 T008: GET /api/drift, GET /api/drift/:host/:stack and the fact disagreements of a
// service over HTTP, the drift.detected Inbox items, and get_drift over MCP. Fake sources only.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import { driftReportSchema, inboxListSchema, stackDriftSchema } from "@infra-plane/contracts";
import {
  createCatalogService,
  createDriftService,
  createRuntimeInventoryService,
  type DriftService,
} from "@infra-plane/core";
import { createDemoDesiredState } from "@infra-plane/desired-fake";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCoverage } from "../src/catalog-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

// The base golden is taken with a document source, so it lists the knowledge tools (spec 120); this harness has none.
const NO_KNOWLEDGE = (t: { name: string }): boolean =>
  t.name !== "knowledge_search" && t.name !== "knowledge_fetch";

const enc = encodeURIComponent;
const H1 = "docker-example-01";
const GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/mcp-tools-list.drift.golden.json",
);

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const get = (h: Harness, op: Operator, path: string) =>
  h.app.request(path, {
    headers: { cookie: `ip_session=${op.cookie}`, origin: ORIGIN, "x-csrf-token": op.csrf },
  });
const mintKey = async (h: Harness, op: Operator): Promise<string> => {
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "drift-tools" }),
  });
  return ((await res.json()) as { secret: string }).secret;
};
let rpcId = 0;
const rpc = async (h: Harness, secret: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

describe("drift over HTTP with the demo sources", () => {
  let h: Harness;
  let op: Operator;
  let drift: DriftService;
  beforeAll(async () => {
    const clock = () => new Date();
    const demo = createDemoRuntimes();
    const runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock },
    );
    await runtime.refreshNow();
    const catalog = createCatalogService(
      createFileCatalog({
        name: "demo",
        path: null,
        seed: [
          ...demoCatalogEntries(),
          {
            name: "ghost",
            displayName: null,
            purpose: "Placed on a stack that does not run.",
            placement: { stack: `${H1}/ghost` },
            docs: [],
            backup: null,
            notes: "",
          },
        ],
        clock,
      }),
      { clock },
    );
    drift = createDriftService({
      sources: [createDemoDesiredState()],
      runtime,
      catalog: () => catalog,
      clock,
    });
    h = await startHarness({
      runtime,
      catalog,
      coverage: buildCoverage(catalog, { clock, runtime }),
      drift,
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("GET /api/drift answers the three seeded drifts and nothing else, audited", async () => {
    const res = await get(h, op, "/api/drift");
    expect(res.status).toBe(200);
    const body = driftReportSchema.parse(await res.json());
    expect(body.stacks.map((s) => [s.stack, s.findings.map((f) => f.kind)])).toEqual([
      ["proxy", ["image-differs"]],
      ["shop", ["unit-extra"]],
      ["metrics", ["undeclared"]],
    ]);
    expect(body.sources).toMatchObject([{ id: "demo-repo", adapter: "fake", ok: true }]);
    expect((await lastAudit("drift.report"))?.outcome).toBe("succeeded");
  });

  it("GET /api/drift/:host/:stack answers one stack with its unit images", async () => {
    const res = await get(h, op, `/api/drift/${enc(H1)}/proxy`);
    expect(res.status).toBe(200);
    const row = stackDriftSchema.parse(await res.json());
    expect(row.findings).toMatchObject([
      {
        kind: "image-differs",
        unit: "edge",
        declared: "registry.example.internal/mirror/caddy:2.7",
        actual: "registry.example.internal/mirror/caddy:2",
      },
    ]);
    expect(row.units).toEqual([
      {
        unit: "edge",
        declared: "registry.example.internal/mirror/caddy:2.7",
        onHost: null,
        running: "registry.example.internal/mirror/caddy:2",
      },
    ]);
    expect((await lastAudit("drift.stack"))?.target).toMatchObject({ host: H1, stack: "proxy" });
  });

  it("an unknown stack is 404 drift.not_found, audited as refused", async () => {
    const res = await get(h, op, `/api/drift/${enc(H1)}/nothing`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("drift.not_found");
    expect((await lastAudit("drift.stack"))?.outcome).toBe("refused");
  });

  it("GET /api/services/:name/disagreements lists the facts live state contradicts", async () => {
    const res = await get(h, op, "/api/services/ghost/disagreements");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { service: "ghost", fact: "placement", stated: `${H1}/ghost`, live: "not running" },
    ]);
    expect(await (await get(h, op, "/api/services/shop/disagreements")).json()).toEqual([]);
    expect((await get(h, op, "/api/services/nothing-here/disagreements")).status).toBe(404);
    expect((await get(h, op, "/api/services/Bad_Name/disagreements")).status).toBe(400);
  });

  it("the Inbox holds one drift.detected item per drifted stack under This week", async () => {
    const res = await get(h, op, "/api/inbox");
    const list = inboxListSchema.parse(await res.json());
    const week = list.groups.find((g) => g.group === "this-week");
    expect(
      week?.items
        .filter((i) => i.kind === "drift.detected")
        .map((i) => i.id)
        .sort(),
    ).toEqual([
      `drift.detected:${H1}/proxy`,
      `drift.detected:${H1}/shop`,
      "drift.detected:docker-example-02/metrics",
    ]);
  });

  it("get_drift is offered over MCP and answers, audited with the key", async () => {
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).toContain("get_drift");
    const out = await rpc(h, secret, "tools/call", {
      name: "get_drift",
      arguments: { host: H1, stack: "shop" },
    });
    const r = out.result as { isError?: boolean; structuredContent?: { stack: string } };
    expect(r.isError).not.toBe(true);
    expect(r.structuredContent?.stack).toBe("shop");
    const entry = (await h.audits()).filter((a) => a.tool === "get_drift").at(-1);
    expect(entry).toMatchObject({ outcome: "succeeded", surface: "mcp" });
  });
});

describe("drift without a desired-state source", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an empty report with no sources, and 404 for a stack", async () => {
    const body = driftReportSchema.parse(await (await get(h, op, "/api/drift")).json());
    expect(body).toMatchObject({ stacks: [], sources: [] });
    expect((await get(h, op, `/api/drift/${enc(H1)}/shop`)).status).toBe(404);
  });

  it("does not offer get_drift over MCP", async () => {
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).not.toContain("get_drift");
  });
});

describe("tools/list golden with a desired-state source", () => {
  let h: Harness;
  let secret = "";
  beforeAll(async () => {
    const clock = () => new Date();
    h = await startHarness({
      drift: createDriftService({ sources: [createDemoDesiredState()], clock }),
    });
    secret = await mintKey(h, await operatorOf(h));
  });
  afterAll(async () => {
    await h.close();
  });

  it("adds get_drift and list_drift_checks (spec 073) and nothing else to the default tool list", async () => {
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
    const base = (
      JSON.parse(readFileSync(join(dirname(GOLDEN), "mcp-tools-list.golden.json"), "utf8")) as {
        name: string;
      }[]
    ).filter(NO_KNOWLEDGE);
    expect(
      tools.map((t) => t.name).filter((n) => n !== "get_drift" && n !== "list_drift_checks"),
    ).toEqual(base.map((t) => t.name));
  });
});
