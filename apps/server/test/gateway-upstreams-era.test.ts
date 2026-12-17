// Spec 175 T009: the upstream era probe against a fake 2025 server and a fake 2026 server, what the
// registry remembers, and what the relay does with each.
import { MCP_META, MCP_PROTOCOL_2026, type McpUpstreamFileEntry } from "@infra-plane/contracts";
import { createAgentKeyService, createAuditService } from "@infra-plane/core";
import { createGateway, createGatewayUpstreams, probeUpstreamEra } from "@infra-plane/gateway";
import { createFakeMcpUpstream, demoMcpServer } from "@infra-plane/mcp-upstream-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

const NOW = new Date("2026-12-17T12:00:00.000Z");
const target = (host: string) => ({
  name: host,
  url: `http://${host}/mcp`,
  headers: {},
  timeoutMs: 1000,
});

const fakeBoth = () =>
  createFakeMcpUpstream({
    servers: {
      "old.example.internal": demoMcpServer(),
      "new.example.internal": { ...demoMcpServer(), era: "2026", tasks: true },
    },
  });

describe("probeUpstreamEra (SC5)", () => {
  it("finds a 2026 upstream, and that it advertises tasks", async () => {
    const fake = fakeBoth();
    const found = await probeUpstreamEra(fake, target("new.example.internal"), NOW);
    expect(found).toEqual({ era: "2026", checkedAt: NOW.toISOString(), tasks: true });
    expect(fake.calls.map((c) => c.method)).toEqual(["server/discover"]);
  });

  it("finds a 2025 upstream by its method-not-found answer", async () => {
    const found = await probeUpstreamEra(fakeBoth(), target("old.example.internal"), NOW);
    expect(found).toMatchObject({ era: "2025", tasks: false });
  });

  it("does not guess when the upstream cannot be reached", async () => {
    const fake = fakeBoth();
    await expect(probeUpstreamEra(fake, target("gone.example.internal"), NOW)).rejects.toThrow();
  });

  it("sends the 2026 envelope with the probe", async () => {
    const seen: unknown[] = [];
    const fake = fakeBoth();
    const send = fake.send.bind(fake);
    fake.send = async (t, m, o) => {
      seen.push(m);
      return send(t, m, o);
    };
    await probeUpstreamEra(fake, target("new.example.internal"), NOW);
    const params = (seen[0] as { params: { _meta: Record<string, unknown> } }).params;
    expect(params._meta[MCP_META.protocolVersion]).toBe(MCP_PROTOCOL_2026);
  });
});

const registry = (entries: McpUpstreamFileEntry[]) => {
  const store = createMemoryStore();
  const fake = fakeBoth();
  const upstreams = createGatewayUpstreams({
    store,
    clock: () => NOW,
    fileEntries: entries,
    adapters: { http: fake },
    readEnv: () => undefined,
  });
  return { store, fake, upstreams };
};
const entry = (name: string, host: string): McpUpstreamFileEntry => ({
  name,
  url: `http://${host}/mcp`,
  policy: "all",
});

describe("the registry remembers the era (D9)", () => {
  it("a Check probes, lists a 2026 upstream statelessly, and shows the era in the view", async () => {
    const { fake, upstreams } = registry([entry("fresh", "new.example.internal")]);
    expect((await upstreams.get("fresh"))?.protocolEra).toBeNull();
    const r = await upstreams.check("fresh");
    expect(r.result).toBe("ok");
    expect(r.tools.map((t) => t.name)).toEqual(["echo", "stats", "restart_thing"]);
    // No handshake against a 2026 server.
    expect(fake.calls.map((c) => c.method)).toEqual(["server/discover", "tools/list"]);
    expect((await upstreams.get("fresh"))?.protocolEra).toEqual({
      era: "2026",
      checkedAt: NOW.toISOString(),
      tasks: true,
    });
  });

  it("a Check of a 2025 upstream keeps the handshake and shows 2025", async () => {
    const { fake, upstreams } = registry([entry("legacy", "old.example.internal")]);
    const r = await upstreams.check("legacy");
    expect(r.result).toBe("ok");
    expect(fake.calls.map((c) => c.method)).toEqual([
      "server/discover",
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
    expect((await upstreams.get("legacy"))?.protocolEra).toMatchObject({ era: "2025" });
  });

  it("a changed address drops the remembered era", async () => {
    const { upstreams } = registry([entry("moving", "new.example.internal")]);
    await upstreams.check("moving");
    expect((await upstreams.get("moving"))?.protocolEra?.era).toBe("2026");
    await upstreams.set(
      { kind: "operator", subject: "op-1", issuer: "https://idp.test" },
      "moving",
      { url: "http://old.example.internal/mcp" },
      null,
    );
    expect((await upstreams.get("moving"))?.protocolEra).toBeNull();
  });

  it("the relay probes once per address and reuses the answer", async () => {
    const { store, fake, upstreams } = registry([entry("fresh", "new.example.internal")]);
    const keys = createAgentKeyService(store, () => NOW);
    const key = await keys.create("agent-one", "op", null, ["fresh"]);
    const gateway = createGateway({
      callerAuth: createAgentKeyCallerAuth(keys),
      upstreams,
      adapters: { http: fake },
      audit: createAuditService(store, () => NOW),
      clock: () => NOW,
      readEnv: () => undefined,
    });
    const send = (id: number) =>
      gateway.handle({
        httpMethod: "POST",
        authorization: `Bearer ${key.secret}`,
        hasSessionCookie: false,
        upstream: "fresh",
        body: {
          jsonrpc: "2.0",
          id,
          method: "tools/list",
          params: {
            _meta: {
              [MCP_META.protocolVersion]: MCP_PROTOCOL_2026,
              [MCP_META.clientCapabilities]: {},
            },
          },
        },
        protocolVersion: MCP_PROTOCOL_2026,
        mcpMethod: "tools/list",
      });
    const a = await send(1);
    expect(a.status).toBe(200);
    await send(2);
    expect(fake.calls.map((c) => c.method)).toEqual([
      "server/discover",
      "tools/list",
      "tools/list",
    ]);
    expect((a.body as { result: { resultType: string; cacheScope: string } }).result).toMatchObject(
      { resultType: "complete", cacheScope: "private" },
    );
  });
});
