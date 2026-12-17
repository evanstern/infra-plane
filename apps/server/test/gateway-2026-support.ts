// Shared setup for the spec 175 gateway tests: a gateway over a scripted upstream that can speak
// either era, a guard that can be told what to say, and calls with the 2026-07-28 headers.
import { createHash } from "node:crypto";
import { MCP_META, MCP_PROTOCOL_2026, type McpUpstreamFileEntry } from "@infra-plane/contracts";
import { type AuditEntry, createAgentKeyService, createAuditService } from "@infra-plane/core";
import {
  createGateway,
  createGatewayUpstreams,
  createTaskBindings,
  type GatewayGuardPort,
  type GatewayGuardRequest,
  type GatewayReply,
} from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

export const rpc = (id: number | string | undefined, method: string, params?: unknown) => ({
  jsonrpc: "2.0",
  ...(id === undefined ? {} : { id }),
  method,
  ...(params === undefined ? {} : { params }),
});

/** A 2026-07-28 request body: `_meta` in params. */
export const modernRpc = (
  id: number | string,
  method: string,
  params: Record<string, unknown> = {},
  meta: Record<string, unknown> = {},
) =>
  rpc(id, method, {
    ...params,
    _meta: {
      [MCP_META.protocolVersion]: MCP_PROTOCOL_2026,
      [MCP_META.clientCapabilities]: {},
      [MCP_META.clientInfo]: { name: "demo-client", version: "1.0.0" },
      ...meta,
    },
  });

export interface Guard extends GatewayGuardPort {
  readonly seen: GatewayGuardRequest[];
  decision: "pass" | "flag" | "block";
  throws: boolean;
}

export const setup2026 = async (
  over: Partial<McpUpstreamFileEntry> = {},
  options: { guard?: boolean } = {},
) => {
  const now = new Date("2026-12-17T12:00:00.000Z");
  const clock = () => now;
  const store = createMemoryStore();
  const audit = createAuditService(store, clock);
  const keys = createAgentKeyService(store, clock);
  const stub = createStubMcpUpstream([
    { name: "echo", readOnlyHint: true },
    { name: "stats", readOnlyHint: true },
    { name: "restart_thing", readOnlyHint: false },
  ]);
  stub.era = "2026";
  stub.tasks = true;
  const entry: McpUpstreamFileEntry = {
    name: "demo",
    url: "http://demo.example.internal/mcp",
    policy: "readOnly",
    ...over,
  };
  const upstreams = createGatewayUpstreams({
    store,
    clock,
    fileEntries: [entry],
    adapters: { http: stub },
    readEnv: () => undefined,
  });
  const guard: Guard = {
    seen: [],
    decision: "pass",
    throws: false,
    async check(req) {
      guard.seen.push(req);
      if (guard.throws) throw new Error("guard down");
      return { decision: guard.decision, reasons: [], spans: [], adapter: "test", ms: 0 };
    },
  };
  const gateway = createGateway({
    callerAuth: createAgentKeyCallerAuth(keys),
    upstreams,
    adapters: { http: stub },
    audit,
    ...(options.guard === false ? {} : { guard }),
    tasks: createTaskBindings(store, clock),
    clock,
    readEnv: () => undefined,
  });
  const alice = await keys.create("agent-alice", "op", null, ["demo"]);
  const bob = await keys.create("agent-bob", "op", null, ["demo"]);

  interface CallOptions {
    key?: string;
    upstream?: string;
    /** Header overrides; `null` removes one. Defaults mirror the body, as a conforming client. */
    headers?: {
      protocolVersion?: string | null;
      mcpMethod?: string | null;
      mcpName?: string | null;
      traceparent?: string;
      tracestate?: string;
    };
  }
  const call = (body: unknown, o: CallOptions = {}): Promise<GatewayReply> => {
    const b = body as {
      method?: string;
      params?: { name?: string; uri?: string; _meta?: Record<string, unknown> };
    };
    const isModern =
      b.params?._meta?.[MCP_META.protocolVersion] !== undefined || b.method === "server/discover";
    const h = o.headers ?? {};
    const pick = <T>(over: T | null | undefined, dflt: T | undefined): T | undefined =>
      over === null ? undefined : (over ?? dflt);
    const protocolVersion = pick(h.protocolVersion, isModern ? MCP_PROTOCOL_2026 : undefined);
    const mcpMethod = pick(h.mcpMethod, isModern ? b.method : undefined);
    const mcpName = pick(h.mcpName, isModern ? (b.params?.name ?? b.params?.uri) : undefined);
    return gateway.handle({
      httpMethod: "POST",
      authorization: `Bearer ${o.key ?? alice.secret}`,
      hasSessionCookie: false,
      upstream: o.upstream ?? "demo",
      body,
      ...(protocolVersion ? { protocolVersion } : {}),
      ...(mcpMethod ? { mcpMethod } : {}),
      ...(mcpName ? { mcpName } : {}),
      ...(h.traceparent ? { traceparent: h.traceparent } : {}),
      ...(h.tracestate ? { tracestate: h.tracestate } : {}),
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
  return { gateway, upstreams, stub, guard, call, entries, keys: { alice, bob }, store };
};

export const errorOf = (r: GatewayReply) =>
  (r.body as { error: { code: number; message: string; data: Record<string, unknown> } }).error;
export const resultOf = (r: GatewayReply) => (r.body as { result: Record<string, unknown> }).result;
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
