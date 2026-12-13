// T010: get_vm_resources, get_vm_metrics, get_rightsizing_hints (read) and propose_disk_grow
// (plan only; never approves). No console operation exists for agents.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import type { MetricPoint, VmResources } from "../src/ports/hypervisor.js";
import { agent, makeHarness } from "./support/harness.js";

const T0 = Date.parse("2026-01-08T00:00:00.000Z");
const week: MetricPoint[] = Array.from({ length: 336 }, (_, i) => ({
  at: new Date(T0 - (335 - i) * 30 * 60_000),
  cpuPct: 5,
  memPct: 50,
  diskReadBps: 0,
  diskWriteBps: 0,
  netInBps: 0,
  netOutBps: 0,
}));
const alloc: VmResources = {
  ref: { node: "node-a", vmid: 101 },
  cores: 4,
  sockets: 1,
  memoryMiB: 8192,
  balloonMiB: null,
  disks: [{ id: "scsi0", sizeGiB: 40, storage: "local", bus: "scsi" }],
  devices: [{ id: "hostpci0", kind: "gpu", name: "Example GPU" }],
  readAt: new Date(T0),
};

const setup = (caps = true) => {
  const h = makeHarness({ diskCeilingGiB: 100 });
  h.hv.caps = { ...h.hv.caps, resources: caps, metrics: caps, resizeDisk: caps };
  h.hv.resources.set(101, alloc);
  h.hv.setMetrics(101, "week", week);
  h.hv.setMetrics(101, "day", week.slice(-48));
  const services = {
    store: h.store,
    hypervisor: h.hv,
    audit: h.audit,
    clock: h.now,
    gate: h.gate,
  } as unknown as OperationServices;
  const call = (id: string, args: unknown) =>
    invokeOperation(operationRegistry, id, args, { services, actor: agent, surface: "mcp" });
  return { h, services, call };
};

describe("read operations", () => {
  it("get_vm_resources states allocation with a read time", async () => {
    const { call } = setup();
    const r = await call("get_vm_resources", { vmid: 101 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value).toMatchObject({ supported: true, vmid: 101, cores: 4, memoryMiB: 8192 });
    expect(r.value.readAt).toBe("2026-01-08T00:00:00.000Z");
    expect((r.value.devices as { kind: string }[])[0]?.kind).toBe("gpu");
  });

  it("get_vm_metrics returns the series of a timeframe, day by default", async () => {
    const { call } = setup();
    const r = await call("get_vm_metrics", { vmid: 101 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value).toMatchObject({ supported: true, timeframe: "day" });
    expect(r.value.points).toHaveLength(48);
    const w = await call("get_vm_metrics", { vmid: 101, timeframe: "week" });
    expect(w.kind === "ok" && (w.value.points as unknown[]).length).toBe(336);
    expect((await call("get_vm_metrics", { vmid: 101, timeframe: "year" })).kind).toBe("invalid");
  });

  it("get_rightsizing_hints returns hints with evidence", async () => {
    const { call } = setup();
    const r = await call("get_rightsizing_hints", { vmid: 101 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    const hints = r.value.hints as { kind: string; evidence: string }[];
    expect(hints.map((x) => x.kind)).toContain("cpu-over");
    expect(hints[0]?.evidence).toBeTruthy();
  });

  it("refuses an unknown VM as not-found, audited", async () => {
    const { call } = setup();
    const r = await call("get_vm_resources", { vmid: 999 });
    expect(r).toMatchObject({ kind: "refused", code: "not-found" });
  });

  it("is audited as a read", async () => {
    const { call, h } = setup();
    await call("get_vm_resources", { vmid: 101 });
    const e = await h.auditEntries();
    expect(e.map((x) => [x.tool, x.outcome])).toEqual([
      ["get_vm_resources", "allowed"],
      ["get_vm_resources", "succeeded"],
    ]);
    expect(e[0]?.target).toEqual({ vmid: 101 });
  });
});

describe("node operations (spec 106)", () => {
  const nodeSetup = (caps = true) => {
    const s = setup();
    s.h.hv.caps = { ...s.h.hv.caps, nodeMetrics: caps };
    s.h.hv.nodeResourceFacts.set("node-a", {
      node: "node-a",
      cores: 16,
      sockets: 1,
      memoryMiB: 65536,
      diskTotalBytes: 100,
      diskUsedBytes: 40,
      uptimeSec: 3600,
      readAt: new Date(T0),
    });
    s.h.hv.nodeMetricPoints.set("node-a:week", week);
    return s;
  };

  it("get_node_resources states allocation with a read time", async () => {
    const { call } = nodeSetup();
    const r = await call("get_node_resources", { node: "node-a" });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value).toMatchObject({ supported: true, node: "node-a", cores: 16, uptimeSec: 3600 });
    expect(r.value.readAt).toBe("2026-01-08T00:00:00.000Z");
  });

  it("get_node_metrics returns the series, day by default, with no hints", async () => {
    const { call } = nodeSetup();
    const w = await call("get_node_metrics", { node: "node-a", timeframe: "week" });
    expect(w.kind === "ok" && (w.value.points as unknown[]).length).toBe(336);
    expect(w.kind === "ok" && "hints" in w.value).toBe(false);
    const d = await call("get_node_metrics", { node: "node-a" });
    expect(d.kind === "ok" && d.value.timeframe).toBe("day");
    expect((await call("get_node_metrics", { node: "node-a", timeframe: "year" })).kind).toBe(
      "invalid",
    );
  });

  it("refuses an unknown node as not-found", async () => {
    const { call } = nodeSetup();
    const r = await call("get_node_resources", { node: "nope" });
    expect(r).toMatchObject({ kind: "refused", code: "not-found" });
  });

  it("is in the default tool set only when the adapter reports nodeMetrics", () => {
    const withCap = nodeSetup().services;
    const without = nodeSetup(false).services;
    const idsOf = (s: typeof withCap) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, portFeatures(s)).map((o) => o.id);
    expect(idsOf(withCap)).toEqual(
      expect.arrayContaining(["get_node_resources", "get_node_metrics"]),
    );
    expect(idsOf(without)).not.toContain("get_node_resources");
  });
});

describe("propose_disk_grow", () => {
  it("proposes a pending plan and never approves or applies it", async () => {
    const { call, h } = setup();
    const r = await call("propose_disk_grow", { vmid: 101, disk: "scsi0", newSizeGiB: 60 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value).toMatchObject({ action: "vm.disk.grow", status: "pending" });
    expect(h.hv.calls.filter((c) => c.action === "resizeDisk")).toHaveLength(0);
    const plans = await h.gate.listPlans({}, { limit: 10 });
    expect(plans.items).toHaveLength(1);
    expect(plans.items[0]?.requestedBy).toEqual(agent);
  });

  it("surfaces the shrink and ceiling codes as refusals", async () => {
    const { call } = setup();
    expect(
      await call("propose_disk_grow", { vmid: 101, disk: "scsi0", newSizeGiB: 30 }),
    ).toMatchObject({ kind: "refused", code: "vm.disk_shrink" });
    expect(
      await call("propose_disk_grow", { vmid: 101, disk: "scsi0", newSizeGiB: 101 }),
    ).toMatchObject({ kind: "refused", code: "vm.disk_ceiling" });
  });

  it("also works through plan_change (the older families' door stays open)", async () => {
    const { call } = setup();
    const r = await call("plan_change", {
      action: "vm.disk.grow",
      vmid: 101,
      params: { disk: "scsi0", newSizeGiB: 60 },
    });
    expect(r.kind).toBe("ok");
  });
});

describe("tool sets", () => {
  it("offers the four operations to an agent when the adapter has the capabilities", () => {
    const { services } = setup();
    const ids = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures(services),
    ).map((o) => o.id);
    for (const id of [
      "get_vm_resources",
      "get_vm_metrics",
      "get_rightsizing_hints",
      "propose_disk_grow",
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("drops them when the adapter lacks the capabilities", () => {
    const { services } = setup(false);
    const ids = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures(services),
    ).map((o) => o.id);
    expect(ids.some((id) => id === "get_vm_resources" || id === "propose_disk_grow")).toBe(false);
  });

  it("has no console operation, for agents or anywhere", () => {
    expect(operationRegistry.list.some((o) => o.id.includes("console"))).toBe(false);
    expect(DEFAULT_AGENT_TOOL_SET.operations.some((id) => id.includes("console"))).toBe(false);
    expect(OPERATOR_ONLY_OPERATIONS.some((id) => id.includes("console"))).toBe(false);
  });
});
