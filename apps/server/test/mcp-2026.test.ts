// Spec 175 T002: /mcp serves 2025-era clients (initialize, tools/list, tools/call) and 2026-07-28
// clients (server/discover, stateless tools/list and tools/call with per-request _meta) on one URL.
// The 2025 tools/list golden is pinned by mcp-tools.test.ts and is not touched here.
import { MCP_META, MCP_PROTOCOL_2026, MCP_RPC_CODES } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let secret: string;
let id = 0;

const META = {
  [MCP_META.protocolVersion]: MCP_PROTOCOL_2026,
  [MCP_META.clientCapabilities]: {},
  [MCP_META.clientInfo]: { name: "demo-client", version: "1.0.0" },
};

const post = async (
  method: string,
  params: Record<string, unknown> | undefined,
  headers: Record<string, string> = {},
) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: JSON.parse(text) as {
      result?: Record<string, unknown>;
      error?: { code: number; message: string; data?: Record<string, unknown> };
    },
  };
};

const modern = (
  method: string,
  params: Record<string, unknown> = {},
  version: string = MCP_PROTOCOL_2026,
) =>
  post(
    method,
    { ...params, _meta: { ...META, [MCP_META.protocolVersion]: version } },
    {
      "mcp-protocol-version": version,
      "mcp-method": method,
      ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
    },
  );

beforeAll(async () => {
  h = await startHarness({});
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "mcp-2026" }),
  });
  secret = ((await res.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
});

describe("a 2025-era client flow (unchanged)", () => {
  it("initialize, tools/list and tools/call work without per-request _meta", async () => {
    const init = await post("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "demo-client", version: "1.0.0" },
    });
    expect(init.body.result?.protocolVersion).toBeTypeOf("string");
    expect(init.body.result).not.toHaveProperty("resultType");
    const list = await post("tools/list", {});
    expect(list.body.result).not.toHaveProperty("resultType");
    expect(list.body.result).not.toHaveProperty("ttlMs");
    expect(((list.body.result?.tools ?? []) as unknown[]).length).toBeGreaterThan(0);
    const call = await post("tools/call", { name: "whoami", arguments: {} });
    expect(call.body.result).not.toHaveProperty("resultType");
    expect(call.body.result?.isError).not.toBe(true);
  });

  it("ping still answers", async () => {
    expect((await post("ping", undefined)).body.result).toEqual({});
  });
});

describe("a 2026-07-28 client flow", () => {
  it("server/discover names the versions, capabilities and identity", async () => {
    const out = await modern("server/discover");
    expect(out.status).toBe(200);
    const r = out.body.result as Record<string, unknown>;
    expect(r.resultType).toBe("complete");
    expect(r.supportedVersions).toContain(MCP_PROTOCOL_2026);
    expect((r.capabilities as Record<string, unknown>).tools).toBeDefined();
    expect(r.ttlMs).toBeTypeOf("number");
    expect(["public", "private"]).toContain(r.cacheScope);
    expect((r._meta as Record<string, unknown>)[MCP_META.serverInfo]).toMatchObject({
      name: "infra-plane",
    });
  });

  it("server/discover works without a version in _meta (the probe)", async () => {
    const out = await post("server/discover", { _meta: {} }, { "mcp-method": "server/discover" });
    expect(out.body.result?.resultType).toBe("complete");
  });

  it("tools/list is stateless, ordered, private and cacheable for a minute", async () => {
    const a = await modern("tools/list");
    const b = await modern("tools/list");
    const r = a.body.result as Record<string, unknown>;
    expect(r.resultType).toBe("complete");
    expect(r.ttlMs).toBe(60_000);
    expect(r.cacheScope).toBe("private");
    expect((r._meta as Record<string, unknown>)[MCP_META.serverInfo]).toBeDefined();
    const names = (r.tools as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(
      (b.body.result as { tools: { name: string }[] }).tools.map((t) => t.name),
    );
    const legacy = await post("tools/list", {});
    expect(names).toEqual(
      (legacy.body.result as { tools: { name: string }[] }).tools.map((t) => t.name),
    );
  });

  it("tools/call carries resultType complete and serverInfo", async () => {
    const out = await modern("tools/call", { name: "whoami", arguments: {} });
    const r = out.body.result as Record<string, unknown>;
    expect(r.resultType).toBe("complete");
    expect(r.isError).not.toBe(true);
    expect((r._meta as Record<string, unknown>)[MCP_META.serverInfo]).toBeDefined();
  });

  it("an unsupported version is -32022 with the supported list", async () => {
    const out = await modern("tools/list", {}, "2099-01-01");
    expect(out.status).toBe(400);
    expect(out.body.error?.code).toBe(MCP_RPC_CODES.unsupportedProtocolVersion);
    expect(out.body.error?.data?.supported).toContain(MCP_PROTOCOL_2026);
  });

  it("a 2026 request whose Mcp-Method differs from the body is -32020", async () => {
    const out = await post(
      "tools/list",
      { _meta: META },
      { "mcp-protocol-version": MCP_PROTOCOL_2026, "mcp-method": "tools/call" },
    );
    expect(out.status).toBe(400);
    expect(out.body.error?.code).toBe(MCP_RPC_CODES.headerMismatch);
  });

  it("still needs an agent key", async () => {
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
    });
    expect(res.status).toBe(401);
  });
});

describe("trace context on /mcp (spec 175 D8)", () => {
  const TP = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

  it("a tool call's audit row records the caller's traceparent from _meta or the header", async () => {
    const before = (await h.audits()).length;
    await post(
      "tools/call",
      {
        name: "whoami",
        arguments: {},
        _meta: { ...META, traceparent: TP, tracestate: "vendor=a" },
      },
      {
        "mcp-protocol-version": MCP_PROTOCOL_2026,
        "mcp-method": "tools/call",
        "mcp-name": "whoami",
      },
    );
    await post(
      "tools/call",
      { name: "whoami", arguments: {} },
      { traceparent: TP, tracestate: "h=1" },
    );
    const rows = (await h.audits()).slice(before).filter((e) => e.tool === "whoami");
    // Each call writes an `allowed` row and an outcome row; both carry the trace.
    const targets = rows.map((r) => (r.target ?? {}) as Record<string, unknown>);
    expect(targets).toHaveLength(4);
    expect(targets.map((t) => t.traceparent)).toEqual([TP, TP, TP, TP]);
    expect(targets.map((t) => t.tracestate)).toEqual(["vendor=a", "vendor=a", "h=1", "h=1"]);
  });

  it("a malformed traceparent is ignored", async () => {
    const before = (await h.audits()).length;
    await post("tools/call", { name: "whoami", arguments: {} }, { traceparent: "bad" });
    const row = (await h.audits()).slice(before).find((e) => e.tool === "whoami");
    expect(row?.target ?? {}).not.toHaveProperty("traceparent");
  });
});
