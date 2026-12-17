// Shared setup for the spec 178 gateway tests: two upstreams (`demo`, `wiki`) behind a router, a
// bundle registry, and keys that reach one, both or none.
import type {
  McpBundleFileEntry,
  McpUpstreamFields,
  McpUpstreamFileEntry,
} from "@infra-plane/contracts";
import { type AuditEntry, createAgentKeyService, createAuditService } from "@infra-plane/core";
import {
  bundleLimitStatus,
  createGateway,
  createGatewayBundles,
  createGatewayUpstreams,
  createRateLimiter,
  type GatewayCallerAuthPort,
  type GatewayLimitDefaults,
  type GatewayOptions,
  type GatewayReply,
  type McpUpstreamPort,
  upstreamLimitStatus,
} from "@infra-plane/gateway";
import { createStubMcpUpstream, type StubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

export { modernRpc, rpc } from "./gateway-2026-support.js";

export const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

export interface Setup178Options {
  readonly bundles?: McpBundleFileEntry[];
  readonly demo?: Partial<McpUpstreamFileEntry>;
  readonly wiki?: Partial<McpUpstreamFileEntry>;
  readonly era?: "2025" | "2026";
  readonly gateway?: Partial<GatewayOptions>;
  /** Wraps the agent-key caller auth (spec 180: the OAuth chain). */
  readonly callerAuth?: (agentKeys: GatewayCallerAuthPort) => GatewayCallerAuthPort;
  readonly env?: Record<string, string>;
  /** Global default limits (spec 178 D4). */
  readonly limitDefaults?: GatewayLimitDefaults;
}

export const setup178 = async (o: Setup178Options = {}) => {
  let now = new Date("2026-12-17T12:00:00.000Z");
  const clock = () => now;
  const store = createMemoryStore();
  const limiter = createRateLimiter(clock);
  const limitDefaults = o.limitDefaults ?? {};
  const audit = createAuditService(store, clock);
  const keys = createAgentKeyService(store, clock);
  const demo = createStubMcpUpstream([
    { name: "echo", readOnlyHint: true },
    { name: "stats", readOnlyHint: true },
    { name: "restart_thing", readOnlyHint: false },
  ]);
  const wiki = createStubMcpUpstream([
    { name: "search_pages", readOnlyHint: true },
    { name: "get_page", readOnlyHint: true },
  ]);
  demo.era = o.era ?? "2025";
  wiki.era = o.era ?? "2025";
  const stubs: Record<string, StubMcpUpstream> = { demo, wiki };
  const router: McpUpstreamPort = {
    transport: "http",
    send: (target, message, options) => {
      const stub = stubs[target.name];
      if (!stub) throw new Error(`no stub for ${target.name}`);
      return stub.send(target, message, options);
    },
  };
  const env = o.env ?? {};
  const files: McpUpstreamFileEntry[] = [
    {
      name: "demo",
      url: "http://demo.example.internal/mcp",
      policy: "readOnly",
      ...o.demo,
    },
    {
      name: "wiki",
      url: "http://wiki.example.internal/mcp",
      policy: "readOnly",
      ...o.wiki,
    },
  ];
  const upstreams = createGatewayUpstreams({
    store,
    clock,
    fileEntries: files,
    adapters: { http: router },
    readEnv: (n) => env[n],
    limitStatus: (name, own) => upstreamLimitStatus(limiter, name, own, limitDefaults),
  });
  const bundles = createGatewayBundles({
    store,
    clock,
    fileEntries: o.bundles ?? [],
    upstreamExists: async (n) => (await upstreams.resolve(n)) !== null,
    limitStatus: (name, own) => bundleLimitStatus(limiter, name, own),
  });
  const gateway = createGateway({
    callerAuth: o.callerAuth
      ? o.callerAuth(createAgentKeyCallerAuth(keys))
      : createAgentKeyCallerAuth(keys),
    upstreams,
    bundles,
    adapters: { http: router },
    audit,
    clock,
    limiter,
    limitDefaults,
    readEnv: (n) => env[n],
    ...o.gateway,
  });
  const both = await keys.create("agent-both", "op", null, ["demo", "wiki"]);
  const demoOnly = await keys.create("agent-demo", "op", null, ["demo"]);
  const none = await keys.create("agent-none", "op");
  const call = (
    body: unknown,
    c: { key?: string; bundle?: string; upstream?: string; protocolVersion?: string } = {},
  ): Promise<GatewayReply> => {
    const b = body as { method?: string; params?: { name?: string } };
    const modern = c.protocolVersion !== undefined;
    return gateway.handle({
      ...(modern
        ? { mcpMethod: b.method ?? "", ...(b.params?.name ? { mcpName: b.params.name } : {}) }
        : {}),
      httpMethod: "POST",
      authorization: `Bearer ${c.key ?? both.secret}`,
      hasSessionCookie: false,
      upstream: c.upstream ?? "demo",
      ...(c.bundle !== undefined ? { bundle: c.bundle } : {}),
      body,
      ...(c.protocolVersion ? { protocolVersion: c.protocolVersion } : {}),
    });
  };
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
    store,
    gateway,
    upstreams,
    bundles,
    stubs,
    demo,
    wiki,
    call,
    entries,
    keys: { both, demoOnly, none },
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
};

export const toolNames = (r: GatewayReply): string[] =>
  ((r.body as { result: { tools: { name: string }[] } }).result.tools ?? []).map((t) => t.name);

export const errOf = (r: GatewayReply) =>
  (r.body as { error: { code: number; data: { error: { code: string } } } }).error;

export type { McpUpstreamFields };
