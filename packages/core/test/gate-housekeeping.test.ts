// Spec 110 SC3: the `node.updates.refresh` family: plan with a preview, operator-only apply, and a
// fingerprint on the node's pending list that refuses a stale plan.
import { describe, expect, it } from "vitest";
import {
  createHousekeepingService,
  type HostHousekeepingPort,
  type HousekeepingService,
  isGateError,
  isNodeTarget,
  type PendingUpdate,
  PortError,
} from "../src/index.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";

const NOW = new Date("2026-01-01T00:00:00.000Z");
const clock = () => NOW;
const upd = (name: string): PendingUpdate => ({
  name,
  currentVersion: "1",
  newVersion: "2",
  security: false,
});

interface Host {
  updates: PendingUpdate[];
  refreshes: string[];
  taskState: "ok" | "failed" | "running";
  refreshError: PortError | null;
  readFails: boolean;
}

const setup = async (over: { stepDeadlineMs?: number; canRefresh?: boolean } = {}) => {
  const host: Host = {
    updates: [upd("a"), upd("b")],
    refreshes: [],
    taskState: "ok",
    refreshError: null,
    readFails: false,
  };
  const port: HostHousekeepingPort = {
    instance: "pve",
    kind: "test",
    capabilities: () => ({
      updates: true,
      disks: false,
      firewall: false,
      refreshUpdates: over.canRefresh ?? true,
    }),
    listNodes: async () => ["node-a"],
    pendingUpdates: async () => {
      if (host.readFails) throw new PortError("Unreachable", "down");
      return { packages: host.updates, at: NOW };
    },
    disks: async () => [],
    firewall: async () => ({ cluster: null, node: null, at: NOW }),
    refreshUpdates: async (node) => {
      if (host.refreshError) throw host.refreshError;
      host.refreshes.push(node);
      return "task-1";
    },
    taskStatus: async () => ({
      status: host.taskState,
      exitMessage: host.taskState === "failed" ? "TASK ERROR: apt failed" : null,
    }),
  };
  const service: HousekeepingService = createHousekeepingService({ clock, instances: [port] });
  await service.refreshNow();
  const h = makeHarness({
    housekeeping: { housekeeping: service, pollMs: 1 },
    ...(over.stepDeadlineMs !== undefined ? { stepDeadlineMs: over.stepDeadlineMs } : {}),
  });
  return { h, host, service };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const plan = (h: Harness, params: Record<string, unknown> = { node: "node-a" }) =>
  h.gate.planChange(opCaller, { action: "node.updates.refresh", params });

const approved = async (h: Harness) => {
  const p = await plan(h);
  return h.gate.approve(operator, "Op", p.id, p.version);
};

describe("node.updates.refresh plan", () => {
  it("plans with a node target, a fingerprint and the documented preview, and refreshes nothing", async () => {
    const { h, host } = await setup();
    const p = await plan(h);
    expect(p.status).toBe("pending");
    expect(p.action).toBe("node.updates.refresh");
    expect(isNodeTarget(p.target)).toBe(true);
    expect(p.target).toMatchObject({ kind: "node", node: "node-a", name: "node-a", vmid: null });
    expect(p.vmid).toBeNull();
    expect(p.destructive).toBe(false);
    expect(p.steps).toHaveLength(1);
    expect(p.fingerprint).toMatchObject({ node: "node-a", pending: 2, targetCounter: 0 });
    expect(p.expectedResult).toContain(
      "the hypervisor refreshes its package lists on node-a; nothing is installed",
    );
    expect(host.refreshes).toEqual([]);
  });

  it("refuses bad params, an unknown node, an unreadable node and a missing family", async () => {
    const { h, host } = await setup();
    expect(await codeOf(plan(h, {}))).toBe("bad-input");
    expect(await codeOf(plan(h, { node: "../x" }))).toBe("bad-input");
    expect(await codeOf(plan(h, { node: "node-a", extra: 1 }))).toBe("bad-input");
    expect(await codeOf(plan(h, { node: "node-z" }))).toBe("not-found");
    host.readFails = true;
    expect(await codeOf(plan(h))).toBe("unreachable");
    const bare = makeHarness();
    expect(await codeOf(plan(bare))).toBe("unsupported");
  });

  it("refuses an adapter that cannot refresh", async () => {
    const { h } = await setup({ canRefresh: false });
    expect(await codeOf(plan(h))).toBe("unsupported");
  });
});

describe("node.updates.refresh apply", () => {
  it("is operator-only: an agent proposes but never approves", async () => {
    const { h } = await setup();
    const p = await h.gate.planChange(agentCaller, {
      action: "node.updates.refresh",
      params: { node: "node-a" },
    });
    expect(await codeOf(h.gate.approve(agentCaller.actor, "Agent", p.id, p.version))).toBe(
      "not-operator",
    );
    expect(await codeOf(h.gate.applyChange(agentCaller, p.id))).toBe("not-approved");
  });

  it("refreshes once, follows the task and ends succeeded with an audit pair", async () => {
    const { h, host } = await setup();
    const a = await approved(h);
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]).toMatchObject({ kind: "node.updates.refresh", status: "succeeded" });
    expect(done.steps[0]?.message).toContain("nothing was installed");
    expect(host.refreshes).toEqual(["node-a"]);
    const audit = await h.auditEntries();
    expect(audit.map((x) => x.tool)).toEqual(["apply_change.intent", "apply_change.outcome"]);
    expect(await h.audit.verify()).toEqual({ intact: true });
  });

  it("refuses a stale plan when the pending list changed (fingerprint)", async () => {
    const { h, host } = await setup();
    const a = await approved(h);
    host.updates = [...host.updates, upd("c")];
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("drift");
    expect((await h.gate.getPlan(a.id)).status).toBe("invalid");
    expect(host.refreshes).toEqual([]);
  });

  it("refuses the second of two plans once the first applied (counter)", async () => {
    const { h } = await setup();
    const a = await approved(h);
    const b = await approved(h);
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
    expect(await codeOf(h.gate.applyChange(opCaller, b.id))).toBe("drift");
  });

  it("ends failed when the task fails, and when the host refuses the call", async () => {
    const s1 = await setup();
    s1.host.taskState = "failed";
    const failed = await s1.h.gate.applyChange(opCaller, (await approved(s1.h)).id);
    expect(failed.outcome).toBe("failed");
    expect(failed.steps[0]?.message).toContain("apt failed");

    const s2 = await setup();
    s2.host.refreshError = new PortError("Forbidden", "permission denied");
    const refused = await s2.h.gate.applyChange(opCaller, (await approved(s2.h)).id);
    expect(refused.outcome).toBe("failed");
  });

  it("ends unknown when the call is lost or the task outlives the step deadline", async () => {
    const s1 = await setup();
    s1.host.refreshError = new PortError("Unreachable", "lost");
    expect((await s1.h.gate.applyChange(opCaller, (await approved(s1.h)).id)).outcome).toBe(
      "unknown",
    );

    const s2 = await setup({ stepDeadlineMs: 1 });
    s2.host.taskState = "running";
    const a = await approved(s2.h);
    const done = await s2.h.gate.applyChange(opCaller, a.id, { waitSec: 5 });
    expect(done.outcome).toBe("unknown");
    expect(done.steps[0]?.message).toMatch(/did not finish in time/);
  });
});
