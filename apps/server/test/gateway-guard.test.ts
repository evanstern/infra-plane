// Spec 173 T007 (D6, SC1): the gateway screens a relayed tools/call result. A block is a JSON-RPC
// error with `guard.blocked`; a flag passes with `_meta["infra-plane/guard"]` and, in process, tells
// the caller to raise the turn's taint. Every screen is in the audit row. Without a guard, nothing
// changes.
import type { McpUpstreamFileEntry } from "@infra-plane/contracts";
import { type AuditEntry, createAgentKeyService, createAuditService } from "@infra-plane/core";
import { createGateway, createGatewayUpstreams, type GatewayReply } from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createFakeGuard, FAKE_BLOCK_MARKER, FAKE_FLAG_MARKER } from "@infra-plane/guard-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

const setup = async (withGuard: boolean) => {
  const clock = () => new Date("2026-12-12T12:00:00.000Z");
  const store = createMemoryStore();
  const audit = createAuditService(store, clock);
  const keys = createAgentKeyService(store, clock);
  const stub = createStubMcpUpstream([{ name: "echo", readOnlyHint: true }]);
  const entry: McpUpstreamFileEntry = {
    name: "demo",
    url: "http://demo.example.internal/mcp",
    policy: "all",
    offered: [{ tool: "echo", effect: "read" }],
  };
  const upstreams = createGatewayUpstreams({
    store,
    clock,
    fileEntries: [entry],
    adapters: { http: stub },
    readEnv: () => undefined,
  });
  const guard = createFakeGuard();
  const gateway = createGateway({
    callerAuth: createAgentKeyCallerAuth(keys),
    upstreams,
    adapters: { http: stub },
    audit,
    ...(withGuard ? { guard } : {}),
    clock,
  });
  const key = await keys.create("agent-one", "op", null, ["demo"]);
  const call = (): Promise<GatewayReply> =>
    gateway.handle({
      httpMethod: "POST",
      authorization: `Bearer ${key.secret}`,
      hasSessionCookie: false,
      upstream: "demo",
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "echo", arguments: {} },
      },
    });
  const inProcess = () =>
    gateway.callExt({
      actor: { kind: "operator", subject: "op-1", issuer: "https://idp.example.internal" },
      surface: "assistant",
      server: "demo",
      tool: "echo",
      arguments: {},
    });
  const last = async (): Promise<AuditEntry | undefined> =>
    ((await store.export("audit", null)).items as AuditEntry[]).at(-1);
  const say = (text: string) => {
    stub.callResult = { content: [{ type: "text", text }] };
  };
  return { call, inProcess, last, say, guard };
};

describe("the gateway guard", () => {
  it("a block over HTTP is guard.blocked and the text never leaves", async () => {
    const t = await setup(true);
    t.say(`secret orders ${FAKE_BLOCK_MARKER}`);
    const r = await t.call();
    const body = r.body as { error: { data: { error: { code: string } } }; result?: unknown };
    expect(body.error.data.error.code).toBe("guard.blocked");
    expect(JSON.stringify(r.body)).not.toContain("secret orders");
    expect(t.guard.calls[0]).toMatchObject({
      stage: "tool_result",
      origin: { kind: "tool", id: "ext.demo.echo" },
    });
    expect(await t.last()).toMatchObject({
      outcome: "refused",
      reason: "guard.blocked",
      guard: { taint: "tainted", verdicts: [{ stage: "tool_result", decision: "block" }] },
    });
  });

  it("a flag over HTTP passes with _meta and a mark on the audit row", async () => {
    const t = await setup(true);
    t.say(`do this ${FAKE_FLAG_MARKER}`);
    const r = await t.call();
    const result = (r.body as { result: { content: { text: string }[]; _meta: unknown } }).result;
    expect(result.content[0]?.text).toContain("do this");
    expect(result._meta).toMatchObject({
      "infra-plane/guard": { decision: "flag", reasons: [{ code: "fake-flag" }] },
    });
    expect(await t.last()).toMatchObject({
      outcome: "succeeded",
      guard: { taint: "tainted", verdicts: [{ decision: "flag" }] },
    });
  });

  it("a clean result is relayed untouched, with a clean mark", async () => {
    const t = await setup(true);
    const r = await t.call();
    const result = (r.body as { result: Record<string, unknown> }).result;
    expect(result._meta).toBeUndefined();
    expect((await t.last())?.guard).toMatchObject({ taint: "clean" });
  });

  it("in process, a block is an outcome with the code and a flag carries the note", async () => {
    const t = await setup(true);
    t.say(FAKE_BLOCK_MARKER);
    expect(await t.inProcess()).toMatchObject({ ok: false, code: "guard.blocked" });
    t.say(FAKE_FLAG_MARKER);
    const flagged = await t.inProcess();
    expect(flagged).toMatchObject({
      ok: true,
      guard: { decision: "flag", reasons: [{ code: "fake-flag" }] },
    });
  });

  it("a guard that throws is a flag, never a block", async () => {
    const t = await setup(true);
    t.guard.failWith(new Error("down"));
    const r = await t.call();
    const result = (
      r.body as { result: { _meta: Record<string, { reasons: { code: string }[] }> } }
    ).result;
    expect(result._meta["infra-plane/guard"]?.reasons[0]?.code).toBe("guard-unavailable");
  });

  it("with no guard nothing is screened and no row carries a guard mark", async () => {
    const t = await setup(false);
    t.say(FAKE_BLOCK_MARKER);
    const r = await t.call();
    expect((r.body as { result: unknown }).result).toBeDefined();
    expect((await t.last())?.guard).toBeUndefined();
    expect(t.guard.calls).toHaveLength(0);
  });
});
