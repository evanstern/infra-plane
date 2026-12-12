// T011: get_health_report and get_entity_health (spec 045, ADR-0022): tool-set gating, bodies,
// refusals and audit targets.
import { describe, expect, it } from "vitest";
import { createHealthService } from "../src/app/health.js";
import {
  type AuditInput,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { createStubCheckSource, sourceCheck } from "./support/stub-health.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");

const setup = async (withHealth = true) => {
  const entries: AuditInput[] = [];
  const src = createStubCheckSource("gatus-example", [
    sourceCheck(NOW, "a", "demo-db", "dns", "--++"),
    sourceCheck(NOW, "b", "demo-db", "ssh", "++++"),
    sourceCheck(NOW, "c", "nowhere-example", "orphan", "++++"),
  ]);
  const health = createHealthService(
    { checkSources: [{ port: src }] },
    {
      clock: () => NOW,
      vms: {
        snapshot: () => ({
          vms: [{ ref: { node: "pve-example", vmid: 9002 }, name: "demo-db" }] as never,
        }),
      },
    },
  );
  await health.refreshNow();
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    ...(withHealth ? { health } : {}),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown) =>
    invokeOperation(operationRegistry, id, input, {
      services,
      actor: { kind: "agent", keyId: "k1" } as never,
      surface: "mcp",
    });
  return { call, entries, services };
};

describe("health operations", () => {
  it("are read operations that need the health service", () => {
    for (const id of ["get_health_report", "get_entity_health"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
      expect(op?.requires).toEqual({ port: "health", feature: "sources" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
    }
  });

  it("are offered only when the health service exists", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const without = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures({ hypervisor: hv, runtime: {} as never }),
    ).map((o) => o.id);
    expect(without).not.toContain("get_health_report");
    expect(without).not.toContain("get_entity_health");
    const withIt = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures({ hypervisor: hv, health: {} as never }),
    ).map((o) => o.id);
    expect(withIt).toContain("get_health_report");
    expect(withIt).toContain("get_entity_health");
  });

  it("get_health_report serves the report, worst first, and is audited", async () => {
    const { call, entries } = await setup();
    const r = await call("get_health_report", {});
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    const out = r.value as { checks: { state: string }[]; findings: unknown[]; sources: unknown[] };
    expect(out.checks[0]?.state).toBe("down");
    expect(out.sources).toHaveLength(1);
    expect(out.findings.length).toBeGreaterThan(0);
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([
      ["get_health_report", "allowed"],
      ["get_health_report", "succeeded"],
    ]);
  });

  it("get_health_report filters by state and findingsOnly", async () => {
    const { call } = await setup();
    const down = await call("get_health_report", { state: "down" });
    const only = await call("get_health_report", { findingsOnly: true });
    if (down.kind !== "ok" || only.kind !== "ok") throw new Error("expected ok");
    expect(
      (down.value as { checks: { state: string }[] }).checks.every((c) => c.state === "down"),
    ).toBe(true);
    expect((only.value as { checks: unknown[] }).checks).toEqual([]);
  });

  it("rejects an unknown state", async () => {
    const { call } = await setup();
    expect((await call("get_health_report", { state: "broken" })).kind).toBe("invalid");
  });

  it("get_entity_health serves one entity with worst, audited with the entity", async () => {
    const { call, entries } = await setup();
    const r = await call("get_entity_health", { entity: "vm:9002" });
    if (r.kind !== "ok") throw new Error(`expected ok, got ${r.kind}`);
    const out = r.value as { worst: string; checks: unknown[] };
    expect(out.worst).toBe("down");
    expect(out.checks).toHaveLength(2);
    expect(entries[0]?.target).toEqual({ entity: "vm:9002" });
  });

  it("get_entity_health refuses a malformed key with health.bad_entity", async () => {
    const { call, entries } = await setup();
    const r = await call("get_entity_health", { entity: "banana" });
    expect(r.kind).toBe("refused");
    if (r.kind !== "refused") return;
    expect(r.code).toBe("health.bad_entity");
    expect(entries.at(-1)?.outcome).toBe("refused");
  });

  it("refuses cleanly when called without the service", async () => {
    const { call } = await setup(false);
    expect((await call("get_health_report", {})).kind).toBe("refused");
  });
});
