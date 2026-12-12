// Spec 048 T003: get_host_hygiene and list_host_hygiene (ADR-0022): read, offered to agents only
// when hygiene is configured, audited, and secret-free.
import { describe, expect, it } from "vitest";
import { createHostFactsStore, createHygieneService } from "../src/app/hygiene/index.js";
import {
  type AuditInput,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubHosts, FP_A, factsOf, stubInventory } from "./support/stub-hosts.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const IDS = ["get_host_hygiene", "list_host_hygiene"];

const setup = async (withHygiene = true) => {
  const entries: AuditInput[] = [];
  const store = createMiniStore();
  const records = createHostFactsStore(store);
  const hygiene = createHygieneService({
    store,
    port: createStubHosts(["vm:9001", "vm:9002"], () => NOW),
    inventory: stubInventory(),
    clock: () => NOW,
  });
  await records.append("vm:9001", {
    at: NOW,
    error: null,
    facts: factsOf("vm:9001", NOW, {
      updates: { pending: 5, security: 2, items: [], truncated: false },
    }),
  });
  await records.append("vm:9002", { at: NOW, error: null, facts: factsOf("vm:9002", NOW) });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    ...(withHygiene ? { hygiene } : {}),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown) =>
    invokeOperation(operationRegistry, id, input, {
      services,
      actor: { kind: "agent", keyId: "k1" } as never,
      surface: "mcp",
    });
  return { call, entries };
};

describe("host hygiene operations", () => {
  it("are read operations that need the hygiene service, offered to agents", () => {
    for (const id of IDS) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
      expect(op?.requires).toEqual({ port: "hygiene", feature: "hosts" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(OPERATOR_ONLY_OPERATIONS).not.toContain(id);
    }
  });

  it("are offered only when the hygiene service exists", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const without = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures({ hypervisor: hv }),
    ).map((o) => o.id);
    const withIt = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures({ hypervisor: hv, hygiene: {} as never }),
    ).map((o) => o.id);
    for (const id of IDS) {
      expect(without).not.toContain(id);
      expect(withIt).toContain(id);
    }
  });

  it("list_host_hygiene serves the rows and the key table, audited", async () => {
    const { call, entries } = await setup();
    const r = await call("list_host_hygiene", {});
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as {
      rows: { entity: string; state: string }[];
      keys: { fingerprint: string; hostCount: number }[];
    };
    expect(out.rows.map((x) => [x.entity, x.state])).toEqual([
      ["vm:9001", "security"],
      ["vm:9002", "current"],
    ]);
    expect(out.keys).toEqual([expect.objectContaining({ fingerprint: FP_A, hostCount: 2 })]);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["list_host_hygiene", "allowed"],
      ["list_host_hygiene", "succeeded"],
    ]);
  });

  it("get_host_hygiene serves one host, audited with the entity", async () => {
    const { call, entries } = await setup();
    const r = await call("get_host_hygiene", { entity: "vm:9001" });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as { state: string; facts: { updates: { security: number } } };
    expect(out.state).toBe("security");
    expect(out.facts.updates.security).toBe(2);
    expect(entries.find((e) => e.outcome === "succeeded")?.target).toEqual({ entity: "vm:9001" });
  });

  it("get_host_hygiene rejects a key that is not a host entity", async () => {
    const { call } = await setup();
    expect((await call("get_host_hygiene", { entity: "stack:a/b" })).kind).toBe("invalid");
    expect((await call("get_host_hygiene", {})).kind).toBe("invalid");
  });

  it("refuses when no hygiene service exists", async () => {
    const { call } = await setup(false);
    expect((await call("list_host_hygiene", {})).kind).not.toBe("ok");
  });

  it("serves no key body, password hash or private key", async () => {
    const { call } = await setup();
    const a = await call("list_host_hygiene", {});
    const b = await call("get_host_hygiene", { entity: "vm:9001" });
    const text = JSON.stringify([a, b]);
    expect(text).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|ssh-ed25519 AAAA|\$6\$|\$y\$/);
  });
});
