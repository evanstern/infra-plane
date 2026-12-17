// Spec 171 T010 (SC2): the app started with IP_ROLE = all, app (with a test gateway behind a fake
// fetch) and gateway. Each serves its half and answers 404 for the other half.
import { createAgentKeyService } from "@infra-plane/core";
import { createFakeMcpUpstream, type FakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createGatewayApp } from "../src/gateway-app.js";
import { buildGateway } from "../src/gateway-wiring.js";
import { type Harness, startHarness } from "./harness.js";

const TOKEN = "service-token-value-for-tests";
const GATEWAY_URL = "http://gateway.example.internal:8080";
const bearer = { authorization: `Bearer ${TOKEN}` };

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

/** Any Hono app: the tests only send requests. */
interface Requester {
  request(path: string, init?: RequestInit): Response | Promise<Response>;
}

const status = async (app: Requester, path: string, init?: RequestInit) =>
  (await app.request(path, init)).status;

const catalogOf = async (app: Requester, auth: Record<string, string> = bearer) =>
  app.request("/gateway/internal/ext/catalog", {
    method: "POST",
    headers: { "content-type": "application/json", ...auth },
    body: "{}",
  });

/** A gateway-role app over a store, as `index.ts` builds it. */
const gatewayRole = (
  store = createMemoryStore(),
  fake: FakeMcpUpstream = createFakeMcpUpstream(),
) => {
  const clock = () => new Date("2026-12-17T12:00:00.000Z");
  const config = loadConfig({
    IP_ROLE: "gateway",
    IP_DATABASE_URL: "postgres://unused@localhost/unused",
    IP_GATEWAY_TOKEN: TOKEN,
    IP_MCP_UPSTREAMS: "fake",
  });
  const audit = {
    record: async () => ({}),
  };
  const gateway = buildGateway(config, {
    clock,
    store,
    audit,
    agentKeys: createAgentKeyService(store, clock),
    fake,
  });
  return { app: createGatewayApp({ store, gateway, clock, token: config.gateway.token }), gateway };
};

describe("role all", () => {
  it("serves the app, the gateway route and, with a token, the internal routes", async () => {
    h = await startHarness({
      configEnv: { IP_MCP_UPSTREAMS: "fake", IP_GATEWAY_TOKEN: TOKEN },
    });
    expect(await status(h.app, "/api/mcp-upstreams")).toBe(401);
    expect(await status(h.app, "/mcp/gateway/demo", { method: "POST", body: "{}" })).toBe(401);
    const ok = await catalogOf(h.app);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { entries: { server: string; state: string }[] };
    expect(body.entries.map((e) => [e.server, e.state])).toContainEqual(["demo", "offered"]);
    const refused = await catalogOf(h.app, { authorization: "Bearer wrong" });
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ error: { code: "gateway.not_allowed" } });
  });

  it("has no internal routes without a token", async () => {
    h = await startHarness({ configEnv: { IP_MCP_UPSTREAMS: "fake" } });
    expect((await catalogOf(h.app)).status).toBe(404);
    expect(await status(h.app, "/mcp/gateway/demo", { method: "POST", body: "{}" })).toBe(401);
  });
});

describe("role gateway", () => {
  it("serves only the gateway route, the internal routes and health", async () => {
    const { app } = gatewayRole();
    expect(await status(app, "/mcp/gateway/demo", { method: "POST", body: "{}" })).toBe(401);
    expect((await catalogOf(app)).status).toBe(200);
    expect((await catalogOf(app, {})).status).toBe(401);
    expect(await status(app, "/healthz")).toBe(200);
    expect(await status(app, "/readyz")).toBe(200);
    for (const path of ["/api/mcp-upstreams", "/api/vms", "/mcp", "/auth/login", "/", "/vms"]) {
      expect(await status(app, path), path).toBe(404);
    }
  });

  it("answers an agent through the gateway route, audited", async () => {
    const store = createMemoryStore();
    const keys = createAgentKeyService(store);
    const { secret } = await keys.create("agent-one", "op", null, ["demo"]);
    const { app } = gatewayRole(store);
    const res = await app.request("/mcp/gateway/demo", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 1, result: { tools: expect.any(Array) } });
  });
});

describe("role app", () => {
  /** An app whose HTTP tool gateway reaches a test gateway role over the same store. */
  const start = async () => {
    const fake = createFakeMcpUpstream();
    let down = false;
    let gw: ReturnType<typeof gatewayRole> | undefined;
    const fetchGateway = (async (input: string | URL | Request, init?: RequestInit) => {
      if (down) throw new TypeError("fetch failed");
      const url = new URL(String(input));
      return (gw as ReturnType<typeof gatewayRole>).app.request(url.pathname, init);
    }) as typeof fetch;
    h = await startHarness({
      configEnv: {
        IP_ROLE: "app",
        IP_MCP_UPSTREAMS: "fake",
        IP_GATEWAY_URL: GATEWAY_URL,
        IP_GATEWAY_TOKEN: TOKEN,
      },
      mcpUpstreamFake: fake,
      gatewayFetch: fetchGateway,
    });
    gw = gatewayRole(h.store, fake);
    return { setDown: (v: boolean) => (down = v) };
  };

  it("serves the app and 404s the gateway route and the internal routes", async () => {
    await start();
    const app = (h as Harness).app;
    expect(await status(app, "/api/mcp-upstreams")).toBe(401);
    expect(await status(app, "/mcp/gateway/demo", { method: "POST", body: "{}" })).toBe(404);
    expect((await catalogOf(app)).status).toBe(404);
  });

  it("reaches the catalog through the gateway over HTTP, and reports degraded when it is down", async () => {
    const ctl = await start();
    const holder = (h as Harness).gatewayHolder;
    const catalog = await holder.current?.extCatalog();
    expect(catalog?.entries.map((e) => [e.server, e.tool, e.state])).toContainEqual([
      "demo",
      "echo",
      "offered",
    ]);
    const ready = await (h as Harness).app.request("/readyz");
    expect(ready.status).toBe(200);
    expect(await ready.json()).toMatchObject({ checks: { toolGateway: "ok" } });

    ctl.setDown(true);
    await expect(holder.current?.extCatalog()).rejects.toMatchObject({
      code: "gateway.unavailable",
    });
    (h as Harness).advance(60_000);
    const degraded = await (h as Harness).app.request("/readyz");
    expect(degraded.status).toBe(200);
    expect(await degraded.json()).toMatchObject({
      ready: true,
      checks: { toolGateway: "degraded" },
    });
  });

  it("keeps the upstream registry in process", async () => {
    await start();
    const list = await (h as Harness).gatewayHolder.admin?.list();
    expect(list?.upstreams.map((u) => u.name)).toContain("demo");
  });
});
