// Spec 077 T007: the gateway relay: caller auth, key scoping, tool policy with the 60 s cache, the
// method allow-list, error codes, and one hash-only audit entry per message.
import { createHash } from "node:crypto";
import type { McpUpstreamFileEntry, ToolPolicy } from "@infra-plane/contracts";
import { type AuditEntry, createAgentKeyService, createAuditService } from "@infra-plane/core";
import { createGateway, createGatewayUpstreams, type GatewayReply } from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const setup = async (
  over: Partial<McpUpstreamFileEntry> = {},
  env: Record<string, string> = {},
) => {
  let now = new Date("2026-12-12T12:00:00.000Z");
  const clock = () => now;
  const store = createMemoryStore();
  const audit = createAuditService(store, clock);
  const keys = createAgentKeyService(store, clock);
  const stub = createStubMcpUpstream([
    { name: "echo", readOnlyHint: true },
    { name: "stats", readOnlyHint: true },
    { name: "restart_thing", readOnlyHint: false },
    { name: "unhinted" },
  ]);
  const entry: McpUpstreamFileEntry = {
    name: "demo",
    url: "http://demo.example.internal/mcp",
    policy: "readOnly", // explicit: the default (allowList, empty) is tested below
    ...over,
  };
  const upstreams = createGatewayUpstreams({
    store,
    clock,
    fileEntries: [entry],
    adapters: { http: stub },
    readEnv: (n) => env[n],
  });
  const gateway = createGateway({
    callerAuth: createAgentKeyCallerAuth(keys),
    upstreams,
    adapters: { http: stub },
    audit,
    clock,
    readEnv: (n) => env[n],
  });
  const reach = await keys.create("agent-one", "op", null, ["demo"]);
  const none = await keys.create("agent-none", "op");
  const wild = await keys.create("agent-wild", "op", null, ["*"]);
  const call = (
    body: unknown,
    o: { key?: string | null; upstream?: string; cookie?: boolean; method?: string } = {},
  ): Promise<GatewayReply> =>
    gateway.handle({
      httpMethod: o.method ?? "POST",
      authorization: o.key === null ? undefined : `Bearer ${o.key ?? reach.secret}`,
      hasSessionCookie: o.cookie ?? false,
      upstream: o.upstream ?? "demo",
      body,
    });
  const entries = async (): Promise<AuditEntry[]> => {
    const out: AuditEntry[] = [];
    let cursor: string | null = null;
    do {
      const page = await store.export("audit", cursor);
      out.push(...(page.items as AuditEntry[]));
      cursor = page.nextCursor;
    } while (cursor !== null);
    return out;
  };
  return {
    gateway,
    upstreams,
    stub,
    call,
    entries,
    keys: { reach, none, wild },
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
};

const rpc = (id: number | string | undefined, method: string, params?: unknown) => ({
  jsonrpc: "2.0",
  ...(id === undefined ? {} : { id }),
  method,
  ...(params === undefined ? {} : { params }),
});
const toolNames = (r: GatewayReply): string[] =>
  ((r.body as { result: { tools: { name: string }[] } }).result.tools ?? []).map((t) => t.name);
const errOf = (r: GatewayReply) =>
  (r.body as { error: { code: number; data: { error: { code: string } } } }).error;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("user story 1: an agent reaches an upstream", () => {
  it("relays initialize, tools/list and a read-only tools/call, with three audit entries", async () => {
    const t = await setup();
    const init = await t.call(rpc(1, "initialize", { protocolVersion: "2025-06-18" }));
    expect(init.status).toBe(200);
    const list = await t.call(rpc(2, "tools/list"));
    expect(toolNames(list)).toEqual(["echo", "stats"]);
    const callRes = await t.call(
      rpc(3, "tools/call", { name: "echo", arguments: { text: "hello" } }),
    );
    expect(callRes.body).toMatchObject({ id: 3, result: { content: [{ text: "ok" }] } });
    const es = await t.entries();
    expect(es.map((e) => [e.surface, e.tool, e.outcome])).toEqual([
      ["gateway", "gateway.initialize", "succeeded"],
      ["gateway", "gateway.tools/list", "succeeded"],
      ["gateway", "gateway.tools/call", "succeeded"],
    ]);
    expect(es[0]?.actor).toEqual({ kind: "agent", keyId: t.keys.reach.key.id });
    expect(es[2]?.target).toMatchObject({ upstream: "demo", tool: "echo" });
    const target = es[2]?.target as { durationMs: number } | undefined;
    expect(typeof target?.durationMs).toBe("number");
  });

  it("refuses a tool that is not read-only: the upstream never sees it, and it is audited", async () => {
    const t = await setup();
    const r = await t.call(rpc(4, "tools/call", { name: "restart_thing", arguments: { n: 1 } }));
    expect(r.status).toBe(200);
    expect(errOf(r).data.error.code).toBe("gateway.tool_not_allowed");
    expect(t.stub.methods()).toEqual(["tools/list"]);
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({
      tool: "gateway.tools/call",
      outcome: "refused",
      reason: "gateway.tool_not_allowed",
    });
    expect(e?.target).toMatchObject({ tool: "restart_thing" });
    // An unhinted tool is not read-only either.
    const u = await t.call(rpc(5, "tools/call", { name: "unhinted", arguments: {} }));
    expect(errOf(u).data.error.code).toBe("gateway.tool_not_allowed");
  });

  it("allowTools lets a non-read-only tool through and lists it", async () => {
    const t = await setup({ allowTools: ["restart_thing"] });
    const list = await t.call(rpc(1, "tools/list"));
    expect(toolNames(list)).toEqual(["echo", "stats", "restart_thing"]);
    const r = await t.call(rpc(2, "tools/call", { name: "restart_thing", arguments: {} }));
    expect(r.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
    expect(t.stub.methods()).toContain("tools/call");
  });

  it("the default policy is allowList with no tools: nothing is listed or callable until named", async () => {
    const t = await setup({ policy: undefined });
    expect(toolNames(await t.call(rpc(1, "tools/list")))).toEqual([]);
    const r = await t.call(rpc(2, "tools/call", { name: "echo", arguments: {} }));
    expect(r.body).toMatchObject({
      error: { data: { error: { code: "gateway.tool_not_allowed" } } },
    });
    expect(t.stub.methods()).not.toContain("tools/call");
    const named = await setup({ policy: undefined, allowTools: ["echo"] });
    expect(toolNames(await named.call(rpc(3, "tools/list")))).toEqual(["echo"]);
  });

  it("allowList allows only the named tools; all allows everything", async () => {
    const policies: [ToolPolicy, string[]][] = [
      ["allowList", ["stats"]],
      ["all", ["echo", "stats", "restart_thing", "unhinted"]],
    ];
    for (const [policy, expected] of policies) {
      const t = await setup({ policy, allowTools: ["stats"] });
      expect(toolNames(await t.call(rpc(1, "tools/list")))).toEqual(expected);
    }
    const t = await setup({ policy: "all" });
    const r = await t.call(rpc(2, "tools/call", { name: "anything", arguments: {} }));
    expect(r.body).toMatchObject({ result: {} });
    expect(t.stub.methods()).toEqual(["tools/call"]); // `all` needs no tool list
  });

  it("a key without the upstream gets 403 gateway.not_allowed, whether or not it exists", async () => {
    const t = await setup();
    for (const upstream of ["demo", "ghost"]) {
      const r = await t.call(rpc(1, "ping"), { key: t.keys.none.secret, upstream });
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ error: { code: "gateway.not_allowed" } });
    }
    expect(t.stub.received).toHaveLength(0);
    const e = (await t.entries()).at(-1);
    expect(e).toMatchObject({ outcome: "refused", reason: "gateway.not_allowed" });
  });

  it("unknown and disabled upstreams are 404 for a key that lists them", async () => {
    const t = await setup();
    const unknown = await t.call(rpc(1, "ping"), { key: t.keys.wild.secret, upstream: "ghost" });
    expect([unknown.status, (unknown.body as { error: { code: string } }).error.code]).toEqual([
      404,
      "gateway.unknown_upstream",
    ]);
    const bad = await t.call(rpc(1, "ping"), { key: t.keys.wild.secret, upstream: "Demo" });
    expect(bad.status).toBe(404);
    await t.upstreams.disable(operator, "demo");
    const off = await t.call(rpc(1, "ping"));
    expect([off.status, (off.body as { error: { code: string } }).error.code]).toEqual([
      404,
      "gateway.upstream_disabled",
    ]);
    expect(t.stub.received).toHaveLength(0);
  });

  it("no bearer is 401, an invalid key is 401, and a session cookie alone is refused", async () => {
    const t = await setup();
    const none = await t.call(rpc(1, "ping"), { key: null });
    expect(none.status).toBe(401);
    expect(none.headers["www-authenticate"]).toBe("Bearer");
    const cookie = await t.call(rpc(1, "ping"), { key: null, cookie: true });
    expect(cookie.status).toBe(401);
    expect(JSON.stringify(cookie.body)).toContain("session cookies are not accepted");
    const bad = await t.call(rpc(1, "ping"), { key: "ipk_nope" });
    expect(bad.status).toBe(401);
    const es = await t.entries();
    expect(es.map((e) => [e.actor.kind, e.outcome])).toEqual([
      ["anonymous", "refused"],
      ["anonymous", "refused"],
      ["anonymous", "refused"],
    ]);
    expect(t.stub.received).toHaveLength(0);
  });
});

describe("methods and bodies", () => {
  it("refuses a method outside the allow-list with -32601 and audits it", async () => {
    const t = await setup();
    const r = await t.call(rpc(1, "sampling/createMessage", { x: 1 }));
    expect(errOf(r)).toMatchObject({
      code: -32601,
      data: { error: { code: "gateway.method_not_allowed" } },
    });
    expect(t.stub.received).toHaveLength(0);
    expect((await t.entries()).at(-1)).toMatchObject({
      tool: "gateway.sampling/createMessage",
      outcome: "refused",
    });
  });

  it("relays a notification as 202 and refuses a bad notification without a body", async () => {
    const t = await setup();
    const ok = await t.call(rpc(undefined, "notifications/initialized"));
    expect([ok.status, ok.body]).toEqual([202, null]);
    const bad = await t.call(rpc(undefined, "notifications/cancelled"));
    expect(bad.status).toBe(405);
  });

  it("refuses batches, non-objects and invalid JSON with -32600", async () => {
    const t = await setup();
    for (const body of [[rpc(1, "ping")], "ping", 7, { jsonrpc: "1.0", method: "ping" }]) {
      const r = await t.call(body);
      expect(r.status).toBe(400);
      expect(errOf(r).code).toBe(-32600);
    }
    const bad = await t.gateway.handle({
      httpMethod: "POST",
      authorization: `Bearer ${t.keys.reach.secret}`,
      hasSessionCookie: false,
      upstream: "demo",
      body: undefined,
      bodyInvalid: true,
    });
    expect(bad.status).toBe(400);
    expect(t.stub.received).toHaveLength(0);
  });

  it("answers anything but POST with 405", async () => {
    const t = await setup();
    const r = await t.call(rpc(1, "ping"), { method: "GET" });
    expect([r.status, r.headers.allow]).toEqual([405, "POST"]);
  });

  it("passes the session id and protocol version both ways", async () => {
    const t = await setup();
    t.stub.sessionId = "up-sess";
    const r = await t.gateway.handle({
      httpMethod: "POST",
      authorization: `Bearer ${t.keys.reach.secret}`,
      hasSessionCookie: false,
      upstream: "demo",
      body: rpc(1, "ping"),
      sessionId: "caller-sess",
      protocolVersion: "2025-06-18",
    });
    expect(r.headers["mcp-session-id"]).toBe("up-sess");
    expect(t.stub.received[0]?.options).toEqual({
      sessionId: "caller-sess",
      protocolVersion: "2025-06-18",
    });
  });

  it("relays resources and prompts and names them in the audit target", async () => {
    const t = await setup();
    await t.call(rpc(1, "resources/read", { uri: "demo://notes" }));
    await t.call(rpc(2, "prompts/get", { name: "greet" }));
    const es = await t.entries();
    expect(es[0]?.target).toMatchObject({ resource: "demo://notes" });
    expect(es[1]?.target).toMatchObject({ prompt: "greet" });
  });
});

describe("user story 3: an upstream is down or slow", () => {
  it("maps unreachable, timeout and error to codes, audited as failed", async () => {
    const t = await setup();
    const expected = {
      unreachable: "gateway.upstream_unreachable",
      timeout: "gateway.upstream_timeout",
      error: "gateway.upstream_error",
    } as const;
    for (const [fail, code] of Object.entries(expected)) {
      t.stub.failWith = fail as keyof typeof expected;
      const r = await t.call(rpc(1, "ping"));
      expect(r.status).toBe(200);
      expect(errOf(r).data.error.code).toBe(code);
      expect((await t.entries()).at(-1)).toMatchObject({ outcome: "failed", reason: code });
    }
  });

  it("relays an upstream JSON-RPC error as it is, audited as failed", async () => {
    const t = await setup();
    t.stub.rpcError = { code: -32603, message: "boom" };
    const r = await t.call(rpc(1, "ping"));
    expect(r.body).toMatchObject({ id: 1, error: { code: -32603, message: "boom" } });
    expect((await t.entries()).at(-1)).toMatchObject({
      outcome: "failed",
      reason: "gateway.upstream_error",
    });
  });

  it("a missing header variable fails by name, never by value", async () => {
    const t = await setup({
      headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_MCP_DEMO_TOKEN" } }],
    });
    const r = await t.call(rpc(1, "ping"));
    expect(JSON.stringify(r.body)).toContain("IP_MCP_DEMO_TOKEN");
    expect(errOf(r).data.error.code).toBe("gateway.upstream_error");
    expect(t.stub.received).toHaveLength(0);
  });

  it("sends the resolved header to the upstream but nowhere else", async () => {
    const SECRET = "relay-secret-value";
    const t = await setup(
      {
        headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_MCP_DEMO_TOKEN" } }],
      },
      { IP_MCP_DEMO_TOKEN: SECRET },
    );
    const r = await t.call(rpc(1, "tools/call", { name: "echo", arguments: { text: SECRET } }));
    expect(t.stub.received.at(-1)?.target.headers).toEqual({ Authorization: SECRET });
    const audit = JSON.stringify(await t.entries());
    expect(audit).not.toContain(SECRET);
    expect(JSON.stringify(r.headers)).not.toContain(SECRET);
  });
});

describe("the tool cache", () => {
  it("caches tools/list for 60 s, then a changed readOnlyHint is refused", async () => {
    const t = await setup();
    const call = () => t.call(rpc(9, "tools/call", { name: "stats", arguments: {} }));
    expect((await call()).body).toMatchObject({ result: {} });
    expect(t.stub.methods().filter((m) => m === "tools/list")).toHaveLength(1);
    // The upstream flips the hint; within the TTL the cached list still decides.
    t.stub.tools[1] = { name: "stats", readOnlyHint: false };
    t.advance(59_000);
    expect((await call()).body).toMatchObject({ result: {} });
    expect(t.stub.methods().filter((m) => m === "tools/list")).toHaveLength(1);
    t.advance(2_000);
    expect(errOf(await call()).data.error.code).toBe("gateway.tool_not_allowed");
    expect(t.stub.methods().filter((m) => m === "tools/list")).toHaveLength(2);
  });

  it("a relayed tools/list refreshes the cache and the tool count", async () => {
    const t = await setup();
    await t.call(rpc(1, "tools/list"));
    await t.call(rpc(2, "tools/call", { name: "echo", arguments: {} }));
    expect(t.stub.methods()).toEqual(["tools/list", "tools/call"]);
    expect((await t.upstreams.get("demo"))?.toolCount).toBe(4);
  });

  it("a failing tool list refuses the call as an upstream failure", async () => {
    const t = await setup();
    t.stub.failWith = "unreachable";
    const r = await t.call(rpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(errOf(r).data.error.code).toBe("gateway.upstream_unreachable");
  });
});

describe("the audit entry (D7)", () => {
  it("holds a SHA-256 of the arguments and never the arguments or the result", async () => {
    const t = await setup();
    const args = { text: "top secret text", n: 2 };
    await t.call(rpc(1, "tools/call", { name: "echo", arguments: args }));
    await t.call(
      rpc(2, "tools/call", { name: "echo", arguments: { n: 2, text: "top secret text" } }),
    );
    await t.call(rpc(3, "tools/call", { name: "echo", arguments: { text: "other" } }));
    const es = await t.entries();
    const hashes = es.map((e) => (e.args as { argsSha256: string }).argsSha256);
    expect(hashes[0]).toBe(sha('{"n":2,"text":"top secret text"}'));
    expect(hashes[1]).toBe(hashes[0]);
    expect(hashes[2]).not.toBe(hashes[0]);
    const text = JSON.stringify(es);
    expect(text).not.toContain("top secret text");
    expect(es[0]?.args).toEqual({ argsSha256: hashes[0] });
  });

  it("answers 503 when the audit log cannot be written", async () => {
    const t = await setup();
    const g = createGateway({
      callerAuth: createAgentKeyCallerAuth({
        verify: async () => ({ id: "k", name: "k", upstreams: ["demo"] }) as never,
      }),
      upstreams: t.upstreams,
      adapters: { http: t.stub },
      audit: {
        record: async () => {
          throw new Error("down");
        },
      },
      clock: () => new Date(),
    });
    const r = await g.handle({
      httpMethod: "POST",
      authorization: "Bearer ipk_x",
      hasSessionCookie: false,
      upstream: "demo",
      body: rpc(1, "ping"),
    });
    expect(r.status).toBe(503);
  });
});
