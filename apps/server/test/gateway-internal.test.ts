// Spec 171 T008 (D7): the internal routes. Bearer service token, JSON bodies checked by the
// contracts schemas, `gateway.not_allowed` as a 401 for a missing or wrong token.
import type { ExtCallRequest } from "@infra-plane/contracts";
import type { ToolGatewayPort } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { bearerMatches, gatewayInternalRoutes } from "../src/gateway-internal.js";

const TOKEN = "service-token-value-for-tests";
const catalog = {
  entries: [
    {
      server: "demo",
      tool: "stats",
      effect: "read",
      state: "offered",
      detail: null,
      description: "Stats",
      inputSchema: { type: "object" },
    },
  ],
};
const outcome = {
  ok: true,
  rendered: { kind: "text", text: "hi", truncated: false, notice: null, isError: false },
};
const call: ExtCallRequest = {
  actor: { kind: "agent", keyId: "k1" },
  surface: "mcp",
  server: "demo",
  tool: "stats",
  arguments: {},
};

const rig = () => {
  const calls: ExtCallRequest[] = [];
  let catalogs = 0;
  const gateway = {
    extCatalog: async () => {
      catalogs++;
      return catalog;
    },
    callExt: async (r: ExtCallRequest) => {
      calls.push(r);
      return outcome;
    },
  } as unknown as ToolGatewayPort;
  const app = gatewayInternalRoutes({ gateway, token: TOKEN });
  const post = (path: string, body: unknown, auth?: string | null) =>
    app.request(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(auth === null ? {} : { authorization: auth ?? `Bearer ${TOKEN}` }),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  return { post, calls, catalogs: () => catalogs, app };
};

describe("internal routes: the service token", () => {
  it("refuses a missing or wrong token with a 401 gateway.not_allowed and runs nothing", async () => {
    const r = rig();
    for (const auth of [null, "Bearer wrong", "Basic abc", `Bearer ${TOKEN}x`, "Bearer"]) {
      for (const path of ["/ext/catalog", "/ext/call"]) {
        const res = await r.post(path, call, auth);
        expect(res.status, `${path} ${auth}`).toBe(401);
        expect(await res.json()).toMatchObject({ error: { code: "gateway.not_allowed" } });
      }
    }
    expect(r.catalogs()).toBe(0);
    expect(r.calls).toHaveLength(0);
  });

  it("compares in constant time and only the exact bearer matches", () => {
    expect(bearerMatches(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(bearerMatches(`bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(bearerMatches(TOKEN, TOKEN)).toBe(false);
    expect(bearerMatches(undefined, TOKEN)).toBe(false);
    expect(bearerMatches("Bearer short", TOKEN)).toBe(false);
  });
});

describe("internal routes: catalog and call", () => {
  it("returns the catalog", async () => {
    const r = rig();
    const res = await r.post("/ext/catalog", {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(catalog);
  });

  it("runs one call and returns the outcome", async () => {
    const r = rig();
    const res = await r.post("/ext/call", call);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(outcome);
    expect(r.calls).toEqual([call]);
  });

  it("refuses a body that is not JSON or not a call, before anything runs", async () => {
    const r = rig();
    expect((await r.post("/ext/call", "{nope")).status).toBe(400);
    const bad = await r.post("/ext/call", { ...call, surface: "ui" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "bad-input" } });
    expect(r.calls).toHaveLength(0);
  });

  it("answers POST only", async () => {
    const r = rig();
    const res = await r.app.request("/ext/catalog", {
      method: "GET",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(404);
  });
});
