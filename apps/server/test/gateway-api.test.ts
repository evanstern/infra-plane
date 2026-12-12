// Spec 077 T009: the gateway route /mcp/gateway/:upstream over HTTP with the demo upstream, the
// Settings API /api/mcp-upstreams, and the key form's upstreams. No network: the upstream is the
// in-process fake.
import { randomBytes } from "node:crypto";
import {
  mcpUpstreamCheckResultSchema,
  mcpUpstreamListSchema,
  mcpUpstreamViewSchema,
} from "@infra-plane/contracts";
import { createFakeMcpUpstream, type FakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const SENTINEL = `sentinel-${randomBytes(18).toString("hex")}`;
let h: Harness;
let fake: FakeMcpUpstream;
let cookie = "";
let csrf = "";
let key = "";
let keyId = "";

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

const gw = (
  body: unknown,
  opts: { token?: string | null; upstream?: string; method?: string } = {},
) =>
  h.app.request(`/mcp/gateway/${opts.upstream ?? "demo"}`, {
    method: opts.method ?? "POST",
    headers: {
      "content-type": "application/json",
      ...(opts.token === null ? {} : { authorization: `Bearer ${opts.token ?? key}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const rpc = (id: number, method: string, params?: unknown) => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params ? { params } : {}),
});

const gatewayAudit = async () => (await h.audits()).filter((e) => e.surface === "gateway");

beforeAll(async () => {
  // The gateway reads a header's variable from the process environment at the moment of a call.
  process.env.IP_MCP_TEST_TOKEN = SENTINEL;
  fake = createFakeMcpUpstream();
  h = await startHarness({
    configEnv: { IP_MCP_UPSTREAMS: "fake" },
    mcpUpstreamFake: fake,
  });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const made = await api("POST", "/api/agent-keys", { name: "gw-agent", upstreams: ["demo"] });
  expect(made.status).toBe(201);
  const body = (await made.json()) as { key: { id: string; upstreams: string[] }; secret: string };
  expect(body.key.upstreams).toEqual(["demo"]);
  key = body.secret;
  keyId = body.key.id;
});
afterAll(async () => {
  delete process.env.IP_MCP_TEST_TOKEN;
  await h.close();
});

describe("user story 1: an agent reaches the demo upstream", () => {
  it("relays initialize, a filtered tools/list and a read-only call, with three audit entries", async () => {
    const before = (await gatewayAudit()).length;
    const init = await gw(rpc(1, "initialize", { protocolVersion: "2025-06-18" }));
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({
      id: 1,
      result: { serverInfo: { name: "demo-upstream" } },
    });
    const list = (await (await gw(rpc(2, "tools/list"))).json()) as {
      result: { tools: { name: string }[] };
    };
    expect(list.result.tools.map((t) => t.name)).toEqual(["echo", "stats", "restart_thing"]);
    const call = await gw(rpc(3, "tools/call", { name: "echo", arguments: { text: "hi" } }));
    expect(await call.json()).toMatchObject({ result: { content: [{ text: "hi" }] } });
    const entries = (await gatewayAudit()).slice(before);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["gateway.initialize", "succeeded"],
      ["gateway.tools/list", "succeeded"],
      ["gateway.tools/call", "succeeded"],
    ]);
    expect(entries.every((e) => e.actor.kind === "agent")).toBe(true);
    expect(entries[0]?.actor).toEqual({ kind: "agent", keyId });
  });

  it("refuses a tool the policy does not name (wipe_thing) without reaching the upstream, and lists nothing the key cannot call", async () => {
    fake.clearCalls();
    const r = await gw(rpc(4, "tools/call", { name: "wipe_thing", arguments: { name: "x" } }));
    const body = (await r.json()) as { error: { code: number; data: { error: { code: string } } } };
    expect(body.error.data.error.code).toBe("gateway.tool_not_allowed");
    expect(fake.calls.some((c) => c.tool === "wipe_thing")).toBe(false);
    const e = (await gatewayAudit()).at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "gateway.tool_not_allowed" });
    expect(JSON.stringify(e)).not.toContain('"name":"x"');
  });

  it("a key without the upstream is 403, no bearer is 401, a cookie alone is 401", async () => {
    const other = (await (
      await api("POST", "/api/agent-keys", { name: "no-upstream" })
    ).json()) as {
      secret: string;
    };
    const r = await gw(rpc(1, "ping"), { token: other.secret });
    expect([r.status, ((await r.json()) as { error: { code: string } }).error.code]).toEqual([
      403,
      "gateway.not_allowed",
    ]);
    expect((await gw(rpc(1, "ping"), { token: null })).status).toBe(401);
    const cookieOnly = await h.app.request("/mcp/gateway/demo", {
      method: "POST",
      headers: { cookie: `ip_session=${cookie}`, "content-type": "application/json" },
      body: JSON.stringify(rpc(1, "ping")),
    });
    expect(cookieOnly.status).toBe(401);
    expect((await gw(undefined, { method: "GET" })).status).toBe(405);
  });

  it("the Audit filter surface=gateway returns only gateway entries", async () => {
    const res = await api("GET", "/api/audit?surface=gateway");
    const page = (await res.json()) as { entries: { surface: string }[] };
    expect(page.entries.length).toBeGreaterThan(3);
    expect(page.entries.every((e) => e.surface === "gateway")).toBe(true);
    expect((await api("GET", "/api/audit?surface=nope")).status).toBe(400);
  });
});

describe("user story 3: an upstream is down or slow", () => {
  it("answers unreachable and timeout, audited as failed", async () => {
    const put = await api("PUT", "/api/mcp-upstreams/slowpoke", {
      expectedVersion: null,
      url: "http://demo.example.internal/mcp",
      timeoutMs: 150,
    });
    expect(put.status).toBe(200);
    const keyAll = (await (
      await api("POST", "/api/agent-keys", { name: "all", upstreams: ["*"] })
    ).json()) as {
      secret: string;
    };
    fake.setDown(true);
    const down = (await (await gw(rpc(1, "ping"), { token: keyAll.secret })).json()) as {
      error: { data: { error: { code: string } } };
    };
    expect(down.error.data.error.code).toBe("gateway.upstream_unreachable");
    fake.reset();
    fake.setDelayMs(400);
    const slow = (await (
      await gw(rpc(1, "ping"), { token: keyAll.secret, upstream: "slowpoke" })
    ).json()) as { error: { data: { error: { code: string } } } };
    expect(slow.error.data.error.code).toBe("gateway.upstream_timeout");
    fake.reset();
    expect((await gatewayAudit()).slice(-2).map((e) => [e.outcome, e.reason])).toEqual([
      ["failed", "gateway.upstream_unreachable"],
      ["failed", "gateway.upstream_timeout"],
    ]);
  });
});

describe("user story 2: /api/mcp-upstreams", () => {
  it("lists the demo server from the baseline, check shows tools with their verdict", async () => {
    const list = mcpUpstreamListSchema.parse(await (await api("GET", "/api/mcp-upstreams")).json());
    expect(list.mode).toBe("fake");
    expect(list.upstreams.find((u) => u.name === "demo")).toMatchObject({
      origin: "file",
      policy: "allowList",
      allowTools: ["echo", "stats", "restart_thing"],
      status: "ok",
    });
    const check = mcpUpstreamCheckResultSchema.parse(
      await (await api("POST", "/api/mcp-upstreams/demo/check")).json(),
    );
    expect(check.result).toBe("ok");
    expect(check.tools.map((t) => [t.name, t.readOnlyHint, t.allowed])).toEqual([
      ["echo", true, true],
      ["stats", true, true],
      ["restart_thing", false, true],
    ]);
  });

  it("add, change the policy, disable, reset: audited, stale version is 409 with the stored server", async () => {
    const add = await api("PUT", "/api/mcp-upstreams/notes", {
      expectedVersion: null,
      url: "http://demo.example.internal/mcp",
      headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_MCP_TEST_TOKEN" } }],
    });
    const view = mcpUpstreamViewSchema.parse(await add.json());
    expect(view).toMatchObject({ origin: "app", version: 1, status: "ok" });
    expect(view.headers).toEqual([
      {
        name: "Authorization",
        valueRef: { kind: "env", name: "IP_MCP_TEST_TOKEN" },
        status: "set",
      },
    ]);
    const stale = await api("PUT", "/api/mcp-upstreams/notes", {
      expectedVersion: 9,
      url: "http://demo.example.internal/mcp",
      policy: "all",
    });
    expect(stale.status).toBe(409);
    const err = (await stale.json()) as {
      error: { code: string; details?: { current?: { name: string } } };
    };
    expect(err.error.code).toBe("mcp_upstream.conflict");
    expect(err.error.details?.current?.name).toBe("notes");
    const demoOff = await api("POST", "/api/mcp-upstreams/demo/disable", { expectedVersion: null });
    expect(((await demoOff.json()) as { enabled: boolean }).enabled).toBe(false);
    expect((await gw(rpc(1, "ping"))).status).toBe(404);
    const reset = await api("DELETE", "/api/mcp-upstreams/demo", { expectedVersion: 1 });
    expect(((await reset.json()) as { upstream: { enabled: boolean } }).upstream.enabled).toBe(
      true,
    );
    expect((await gw(rpc(1, "ping"))).status).toBe(200);
    expect(
      (await api("PUT", "/api/mcp-upstreams/Bad", { expectedVersion: null, url: "http://x" }))
        .status,
    ).toBe(400);
    expect((await api("POST", "/api/mcp-upstreams/ghost/check")).status).toBe(404);
  });

  it("no response, audit entry or relayed message holds the header value", async () => {
    await api("POST", "/api/mcp-upstreams/notes/check");
    const keyAll = (await (
      await api("POST", "/api/agent-keys", { name: "all2", upstreams: ["*"] })
    ).json()) as {
      secret: string;
    };
    await gw(rpc(1, "tools/call", { name: "echo", arguments: { text: "a" } }), {
      token: keyAll.secret,
      upstream: "notes",
    });
    expect(fake.calls.at(-1)?.headers).toEqual({ Authorization: SENTINEL });
    const everything = JSON.stringify([
      await (await api("GET", "/api/mcp-upstreams")).json(),
      await h.audits(),
    ]);
    expect(everything).not.toContain(SENTINEL);
  });

  it("refuses bad upstream names on a key", async () => {
    const r = await api("POST", "/api/agent-keys", { name: "bad", upstreams: ["Has Space"] });
    expect(r.status).toBe(400);
    const list = (await (await api("GET", "/api/agent-keys")).json()) as {
      keys: { name: string; upstreams: string[] }[];
    };
    expect(list.keys.find((k) => k.name === "gw-agent")?.upstreams).toEqual(["demo"]);
  });
});
