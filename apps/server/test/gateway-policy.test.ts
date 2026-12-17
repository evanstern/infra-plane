// Spec 172 T008: the gateway asks the policy engine for each tools/call and filters tools/list, with
// `ext.read` / `ext.change` and the server and tool names as context; log-only policies are noted;
// and without a port (or under legacy) nothing changes.
import { createCedarAuthorization } from "@infra-plane/authz-cedar";
import type { McpUpstreamFileEntry } from "@infra-plane/contracts";
import {
  type AuditEntry,
  createAgentKeyService,
  createAuditService,
  createAuthorizationService,
  createLegacyAuthorization,
} from "@infra-plane/core";
import { createGateway, createGatewayUpstreams, type GatewayReply } from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";
import { createGatewayPolicy } from "../src/gateway-policy.js";

const POLICIES = `
@id("no-restart")
@reason("restart_thing is not callable from the gateway")
forbid (principal, action == Action::"ext.change", resource)
when { context.server == "demo" && context.tool == "restart_thing" };

@id("trial-stats")
@mode("log-only")
forbid (principal, action == Action::"ext.read", resource)
when { context.tool == "stats" };
`;

const setup = async (mode: "cedar" | "legacy" | "none") => {
  const clock = () => new Date("2026-12-12T12:00:00.000Z");
  const store = createMemoryStore();
  const audit = createAuditService(store, clock);
  const keys = createAgentKeyService(store, clock);
  const stub = createStubMcpUpstream([
    { name: "echo", readOnlyHint: true },
    { name: "stats", readOnlyHint: true },
    { name: "restart_thing", readOnlyHint: false },
  ]);
  const entry: McpUpstreamFileEntry = {
    name: "demo",
    url: "http://demo.example.internal/mcp",
    policy: "all",
    offered: [
      { tool: "echo", effect: "read" },
      { tool: "stats", effect: "read" },
      { tool: "restart_thing", effect: "change" },
    ],
  };
  const upstreams = createGatewayUpstreams({
    store,
    clock,
    fileEntries: [entry],
    adapters: { http: stub },
    readEnv: () => undefined,
  });
  const authz = createAuthorizationService({
    store,
    port:
      mode === "cedar"
        ? createCedarAuthorization({ extraPolicies: [{ name: "p.cedar", text: POLICIES }] })
        : createLegacyAuthorization(),
    audit,
    clock,
  });
  const gateway = createGateway({
    callerAuth: createAgentKeyCallerAuth(keys),
    upstreams,
    adapters: { http: stub },
    audit,
    ...(mode === "none" ? {} : { policy: createGatewayPolicy(authz) }),
    clock,
  });
  const key = await keys.create("agent-one", "op", null, ["demo"]);
  const call = (body: unknown): Promise<GatewayReply> =>
    gateway.handle({
      httpMethod: "POST",
      authorization: `Bearer ${key.secret}`,
      hasSessionCookie: false,
      upstream: "demo",
      body,
    });
  const entries = async (): Promise<AuditEntry[]> =>
    (await store.export("audit", null)).items as AuditEntry[];
  return { call, entries, stub };
};

const rpc = (id: number, method: string, params?: unknown) => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params === undefined ? {} : { params }),
});
const names = (r: GatewayReply): string[] =>
  ((r.body as { result: { tools: { name: string }[] } }).result.tools ?? []).map((t) => t.name);
const errCode = (r: GatewayReply) =>
  (r.body as { error: { data: { error: { code: string } } } }).error.data.error.code;

describe("the gateway asks the policy engine", () => {
  it("refuses a forbidden tool, never reaches the upstream, and audits the policy id", async () => {
    const t = await setup("cedar");
    const r = await t.call(rpc(1, "tools/call", { name: "restart_thing", arguments: {} }));
    expect(errCode(r)).toBe("authz.denied");
    expect(t.stub.methods()).not.toContain("tools/call");
    const row = (await t.entries()).at(-1);
    expect(row).toMatchObject({
      tool: "gateway.tools/call",
      outcome: "refused",
      authz: { decision: "deny" },
    });
    // A new key is read-only, so its tier names itself too.
    expect(row?.authz?.policyIds).toContain("no-restart");
  });

  it("allows another tool and names the deciding policies on its row", async () => {
    const t = await setup("cedar");
    const r = await t.call(rpc(2, "tools/call", { name: "echo", arguments: { text: "x" } }));
    expect(r.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
    const row = (await t.entries()).at(-1);
    expect(row?.authz?.decision).toBe("allow");
    expect(row?.authz?.policyIds.length).toBeGreaterThan(0);
  });

  it("filters tools/list to what the caller may call", async () => {
    const t = await setup("cedar");
    expect(names(await t.call(rpc(3, "tools/list")))).toEqual(["echo", "stats"]);
  });

  it("a log-only policy lets the call run and writes authz.would_deny", async () => {
    const t = await setup("cedar");
    const r = await t.call(rpc(4, "tools/call", { name: "stats", arguments: {} }));
    expect(r.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
    const rows = await t.entries();
    const would = rows.find((e) => e.tool === "authz.would_deny");
    expect(would).toMatchObject({
      surface: "gateway",
      args: { policyIds: ["trial-stats"] },
      authz: { decision: "allow", policyIds: ["trial-stats"] },
    });
  });

  it.each(["legacy", "none"] as const)(
    "allows everything the upstream policy allows (%s)",
    async (mode) => {
      const t = await setup(mode);
      expect(names(await t.call(rpc(5, "tools/list")))).toEqual(["echo", "stats", "restart_thing"]);
      const r = await t.call(rpc(6, "tools/call", { name: "restart_thing", arguments: {} }));
      expect(r.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
      for (const e of await t.entries()) expect(e.authz).toBeUndefined();
    },
  );
});
