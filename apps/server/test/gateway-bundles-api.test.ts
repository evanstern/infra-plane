// Spec 178 D1: /api/mcp-bundles (Settings) and the bundle route over HTTP, on the demo upstream.
import { mcpBundleListSchema, mcpBundleViewSchema } from "@infra-plane/contracts";
import { createFakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie = "";
let csrf = "";
let key = "";

const api = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

const bundleCall = (name: string, body: unknown) =>
  h.app.request(`/mcp/gateway/bundle/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  h = await startHarness({
    configEnv: { IP_MCP_UPSTREAMS: "fake" },
    mcpUpstreamFake: createFakeMcpUpstream(),
  });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const made = await api("POST", "/api/agent-keys", { name: "b-agent", upstreams: ["demo"] });
  key = ((await made.json()) as { secret: string }).secret;
});

describe("/api/mcp-bundles", () => {
  it("creates a bundle, serves it on its endpoint, audits, and resets", async () => {
    const put = await api("PUT", "/api/mcp-bundles/mine", {
      expectedVersion: null,
      description: "Demo reads",
      tools: ["ext.demo.echo", "ext.demo.stats"],
    });
    expect(put.status).toBe(200);
    const view = mcpBundleViewSchema.parse(await put.json());
    expect(view).toMatchObject({ origin: "app", version: 1, path: "/mcp/gateway/bundle/mine" });

    const list = mcpBundleListSchema.parse(await (await api("GET", "/api/mcp-bundles")).json());
    expect(list.bundles.map((b) => b.name)).toEqual(["mine"]);

    const tools = await bundleCall("mine", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const names = (
      (await tools.json()) as { result: { tools: { name: string }[] } }
    ).result.tools.map((t) => t.name);
    expect(names).toEqual(["demo__echo", "demo__stats"]);

    const out = await bundleCall("mine", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "demo__restart_thing", arguments: {} },
    });
    const body = (await out.json()) as { error: { data: { error: { code: string } } } };
    expect(body.error.data.error.code).toBe("gateway.not_in_bundle");

    const audits = (await h.audits()).filter((e) => e.surface === "gateway");
    expect(audits.at(-1)).toMatchObject({ outcome: "refused", reason: "gateway.not_in_bundle" });

    const reset = await api("DELETE", "/api/mcp-bundles/mine", { expectedVersion: 1 });
    expect(((await reset.json()) as { bundle: unknown }).bundle).toBeNull();
    expect((await bundleCall("mine", { jsonrpc: "2.0", id: 3, method: "ping" })).status).toBe(404);
  });

  it("refuses a stale version (409 with the stored bundle) and an unknown server (422)", async () => {
    await api("PUT", "/api/mcp-bundles/two", { expectedVersion: null, tools: ["ext.demo.*"] });
    const stale = await api("PUT", "/api/mcp-bundles/two", {
      expectedVersion: 7,
      tools: ["ext.demo.*"],
    });
    expect(stale.status).toBe(409);
    const err = (await stale.json()) as {
      error: { code: string; details?: { current?: { name: string } } };
    };
    expect(err.error.code).toBe("mcp_bundle.conflict");
    expect(err.error.details?.current?.name).toBe("two");
    const bad = await api("PUT", "/api/mcp-bundles/three", {
      expectedVersion: null,
      tools: ["ext.nowhere.*"],
    });
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe(
      "mcp_bundle.invalid",
    );
    expect((await api("PUT", "/api/mcp-bundles/Bad", { expectedVersion: null })).status).toBe(400);
  });

  it("is operator only", async () => {
    const res = await h.app.request("/api/mcp-bundles");
    expect(res.status).toBe(401);
  });
});
