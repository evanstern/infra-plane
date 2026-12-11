// T008/T009: tool sets resolve against the registry and the ports' capabilities (spec 037 US3).
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createRegistry,
  DEFAULT_AGENT_TOOL_SET,
  defineOperation,
  hasFeature,
  OPERATOR_ONLY_OPERATIONS,
  operationRegistry,
  portFeatures,
  resolveKeyToolSet,
  resolveToolSet,
  type ToolSet,
  toolSets,
} from "../src/index.js";

const op = (id: string, requires?: Parameters<typeof defineOperation>[0]["requires"]) =>
  defineOperation({
    id,
    description: id,
    input: z.object({}),
    effect: "read",
    ...(requires ? { requires } : {}),
    run: async () => ({}),
  });

const features = { hypervisor: { taskLog: true, backups: { list: false, create: true } } };

describe("hasFeature", () => {
  it("follows dotted paths and treats missing or non-true as false", () => {
    expect(hasFeature(features, { port: "hypervisor", feature: "taskLog" })).toBe(true);
    expect(hasFeature(features, { port: "hypervisor", feature: "backups.create" })).toBe(true);
    expect(hasFeature(features, { port: "hypervisor", feature: "backups.list" })).toBe(false);
    expect(hasFeature(features, { port: "hypervisor", feature: "nope.deeper" })).toBe(false);
    expect(hasFeature(features, { port: "llm", feature: "streaming" })).toBe(false);
  });
});

describe("resolveToolSet", () => {
  const a = op("a");
  const b = op("b", { port: "hypervisor", feature: "backups.list" });
  const c = op("c", [
    { port: "hypervisor", feature: "taskLog" },
    { port: "hypervisor", feature: "backups.create" },
  ]);
  const d = op("d", [
    { port: "hypervisor", feature: "taskLog" },
    { port: "hypervisor", feature: "backups.list" },
  ]);
  const registry = createRegistry([a, b, c, d]);

  it("keeps set order, drops unknown ids and unmet requirements", () => {
    const set: ToolSet = { id: "t", operations: ["c", "ghost", "b", "a", "d"] };
    expect(resolveToolSet(registry, set, features).map((o) => o.id)).toEqual(["c", "a"]);
  });

  it("drops an operation when its port is not configured", () => {
    expect(resolveToolSet(registry, { id: "t", operations: ["c"] }, {}).map((o) => o.id)).toEqual(
      [],
    );
  });
});

describe("default agent tool set", () => {
  it("lists every registered operation but the operator-only ones, in registry order", () => {
    expect(DEFAULT_AGENT_TOOL_SET.id).toBe("agent.default");
    expect(DEFAULT_AGENT_TOOL_SET.operations).toEqual(
      operationRegistry.list
        .map((o) => o.id)
        .filter((id) => !OPERATOR_ONLY_OPERATIONS.includes(id)),
    );
    expect(OPERATOR_ONLY_OPERATIONS).toEqual(["update_service"]);
    expect(operationRegistry.list).toHaveLength(28);
    expect(DEFAULT_AGENT_TOOL_SET.operations).toHaveLength(27);
    expect(toolSets.get("agent.default")).toBe(DEFAULT_AGENT_TOOL_SET);
  });

  it("offers all 27 when the hypervisor has every feature and a runtime, health and catalog service exist, and drops get_task_log without taskLog", () => {
    const full = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
    });
    expect(resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, full)).toHaveLength(27);
    const off = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: false }) } as never,
    });
    const ids = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, off).map((o) => o.id);
    expect(ids).toHaveLength(18);
    expect(ids).not.toContain("get_task_log");
  });

  it("leaves the three catalog operations out when no catalog is configured, and never offers update_service to an agent", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const withCatalog = portFeatures({
      hypervisor: hv,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
    });
    const without = portFeatures({ hypervisor: hv, runtime: {} as never, health: {} as never });
    const ids = (f: typeof without) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(without)).toHaveLength(24);
    for (const id of ["list_services", "get_service", "get_coverage"]) {
      expect(ids(without)).not.toContain(id);
      expect(ids(withCatalog)).toContain(id);
    }
    expect(ids(withCatalog)).not.toContain("update_service");
  });

  it("leaves the two health operations out when no health service exists", () => {
    const none = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
    });
    const ids = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, none).map((o) => o.id);
    expect(ids).toHaveLength(22);
    expect(ids).not.toContain("get_health_report");
    expect(ids).not.toContain("get_entity_health");
  });

  it("leaves the three runtime operations out when no runtime is configured (ADR-0022 point 4)", () => {
    const none = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
    });
    const ids = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, none).map((o) => o.id);
    expect(ids).toHaveLength(19);
    for (const id of ["list_runtime_hosts", "get_stack", "get_workload_logs"]) {
      expect(ids).not.toContain(id);
      expect(operationRegistry.get(id)?.effect).toBe("read");
    }
  });
});

describe("resolveKeyToolSet", () => {
  const full = { hypervisor: { taskLog: true } };
  it("null and undefined mean the default set", () => {
    for (const id of [null, undefined]) {
      const r = resolveKeyToolSet(operationRegistry, id, full);
      expect(r.operations).toHaveLength(19);
      expect(r.warning).toBeUndefined();
      expect(r.registry.get("whoami")).toBeDefined();
    }
  });

  it("an unknown id gives an empty set and a warning", () => {
    const r = resolveKeyToolSet(operationRegistry, "agent.nope", full);
    expect(r.operations).toEqual([]);
    expect(r.registry.list).toEqual([]);
    expect(r.warning).toContain("agent.nope");
  });
});
