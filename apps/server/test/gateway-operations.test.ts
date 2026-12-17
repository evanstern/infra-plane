// Spec 077 T008: gateway_upstreams_list (read, offered to agents) and the four writes (record,
// operator only, with a preview and an inverse, audited, conflict on a stale version).

import {
  type AuditInput,
  createAgentKeyService,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
  withGateErrors,
} from "@infra-plane/core";
import { createGateway, createGatewayUpstreams } from "@infra-plane/gateway";
import { createStubMcpUpstream } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const WRITES = [
  "gateway_upstream_set",
  "gateway_upstream_disable",
  "gateway_upstream_enable",
  "gateway_upstream_reset",
];
const body = {
  name: "notes",
  expectedVersion: null,
  url: "http://notes.example.internal/mcp",
  policy: "allowList",
  allowTools: ["read"],
};

const setup = () => {
  const entries: AuditInput[] = [];
  const store = createMemoryStore();
  const stub = createStubMcpUpstream();
  const upstreams = createGatewayUpstreams({
    store,
    clock: () => NOW,
    adapters: { http: stub },
    readEnv: () => "x",
  });
  const audit = {
    record: async (input: AuditInput) => {
      entries.push(input);
      return input as never;
    },
  };
  const gateway = createGateway({
    callerAuth: createAgentKeyCallerAuth(createAgentKeyService(store)),
    upstreams,
    adapters: { http: stub },
    audit,
    clock: () => NOW,
  });
  const services = {
    audit,
    gateway,
    gatewayAdmin: withGateErrors(upstreams),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services };
};

describe("registration", () => {
  it("gateway_upstreams_list is a read operation offered to agents", () => {
    const op = operationRegistry.get("gateway_upstreams_list");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(op?.requires).toEqual({ port: "gateway", feature: "configured" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("gateway_upstreams_list");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("gateway_upstreams_list");
  });

  it("the four writes are operator-only record operations with a preview and an inverse", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(op?.requires).toEqual({ port: "gateway", feature: "write" });
      expect(typeof op?.preview).toBe("function");
      expect(WRITES).toContain(op?.inverse?.operation);
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
  });

  it("is offered only when the gateway service exists", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (withGateway: boolean) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(withGateway ? { gatewayAdmin: {} as never } : {}) }),
      ).map((o) => o.id);
    expect(ids(false)).not.toContain("gateway_upstreams_list");
    expect(ids(true)).toContain("gateway_upstreams_list");
    for (const id of WRITES) expect(ids(true)).toContain(id);
  });
});

describe("gateway_upstreams_list and the writes", () => {
  it("lists the servers, audited, to an agent", async () => {
    const { call, entries } = setup();
    expect((await call("gateway_upstream_set", body)).kind).toBe("ok");
    const res = await call("gateway_upstreams_list", {}, agent);
    const out = (res as { kind: "ok"; value: { upstreams: { name: string; policy: string }[] } })
      .value;
    expect(out.upstreams).toMatchObject([{ name: "notes", policy: "allowList" }]);
    expect(entries.at(-1)).toMatchObject({ tool: "gateway_upstreams_list", outcome: "succeeded" });
  });

  it("set, disable, enable and reset are audited writes by the operator", async () => {
    const { call, entries } = setup();
    for (const [id, input] of [
      ["gateway_upstream_set", body],
      ["gateway_upstream_disable", { name: "notes" }],
      ["gateway_upstream_enable", { name: "notes" }],
      ["gateway_upstream_reset", { name: "notes" }],
    ] as const) {
      expect((await call(id, input)).kind).toBe("ok");
    }
    expect(entries.filter((e) => e.outcome === "succeeded").map((e) => e.tool)).toEqual(WRITES);
    expect(entries.find((e) => e.outcome === "succeeded")?.target).toEqual({ upstream: "notes" });
  });

  it("refuses an agent with not-operator, a stale version as conflict and a bad name as invalid", async () => {
    const { call } = setup();
    for (const id of WRITES) {
      const input = id === "gateway_upstream_set" ? body : { name: "notes" };
      expect(await call(id, input, agent)).toMatchObject({ kind: "refused", code: "not-operator" });
    }
    await call("gateway_upstream_set", body);
    expect(await call("gateway_upstream_set", { ...body, expectedVersion: 9 })).toMatchObject({
      kind: "refused",
      code: "mcp_upstream.conflict",
    });
    expect((await call("gateway_upstream_set", { ...body, name: "Notes" })).kind).toBe("invalid");
    expect(await call("gateway_upstream_disable", { name: "ghost" })).toMatchObject({
      kind: "refused",
      code: "mcp_upstream.not_found",
    });
  });

  it("previews write nothing, and inverses undo", async () => {
    const { call, services } = setup();
    await call("gateway_upstream_set", body);
    for (const id of WRITES) {
      const input =
        id === "gateway_upstream_set" ? { ...body, expectedVersion: 1 } : { name: "notes" };
      const preview = await operationRegistry
        .get(id)
        ?.preview?.({ services, actor: operator }, input);
      expect(preview?.records).toMatchObject([{ kind: "mcp-upstream", id: "notes" }]);
    }
    expect((await services.gatewayAdmin?.get("notes"))?.version).toBe(1);
    expect(operationRegistry.get("gateway_upstream_set")?.inverse?.input(body, {})).toEqual({
      name: "notes",
    });
    const r = await call("gateway_upstream_reset", { name: "notes" });
    const undo = operationRegistry
      .get("gateway_upstream_reset")
      ?.inverse?.input({ name: "notes" }, (r as { kind: "ok"; value: unknown }).value);
    expect(undo).toMatchObject({ name: "notes", expectedVersion: null, policy: "allowList" });
    expect((await call("gateway_upstream_set", undo)).kind).toBe("ok");
  });
});
