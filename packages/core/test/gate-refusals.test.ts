import { describe, expect, it } from "vitest";
import { isGateError } from "../src/domain/plan.js";
import {
  agent,
  agentCaller,
  type Harness,
  makeHarness,
  opCaller,
  operator,
  planApproved,
} from "./support/harness.js";

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const TTL_MS = 15 * 60_000;
const pending = (h: Harness, action = "vm.reboot", vmid = 101, params?: Record<string, unknown>) =>
  h.gate.planChange(opCaller, { action, vmid, ...(params ? { params } : {}) });

describe("apply refusals by status", () => {
  it("pending → not-approved", async () => {
    const h = makeHarness();
    const p = await pending(h);
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("not-approved");
  });

  it("rejected → rejected", async () => {
    const h = makeHarness();
    const p = await pending(h);
    await h.gate.reject(operator, "Op", p.id, p.version);
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("rejected");
  });

  it("expired (clock) → expired, for pending and approved plans", async () => {
    const h = makeHarness();
    const a = await pending(h);
    const b = await planApproved(h, "vm.reboot", 101);
    h.advance(TTL_MS);
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("expired");
    expect(await codeOf(h.gate.applyChange(opCaller, b.id))).toBe("expired");
    expect((await h.gate.getPlan(b.id)).status).toBe("expired");
    expect(h.hv.calls).toHaveLength(0);
  });

  it("invalid → invalid", async () => {
    const h = makeHarness();
    const p = await planApproved(h, "vm.reboot", 101);
    h.hv.patchVm(101, { lock: "backup" });
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("drift");
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("invalid");
  });

  it("applying → already-claimed", async () => {
    const h = makeHarness();
    const release = h.hv.hold();
    const p = await planApproved(h, "vm.reboot", 101);
    const first = await h.gate.applyChange(opCaller, p.id, { waitSec: 0 });
    expect(first.status).toBe("applying");
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("already-claimed");
    release();
    await h.gate.idle();
  });

  it("applied → already-applied", async () => {
    const h = makeHarness();
    const p = await planApproved(h, "vm.reboot", 101);
    expect((await h.gate.applyChange(opCaller, p.id)).status).toBe("applied");
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("already-applied");
    expect(h.hv.calls).toHaveLength(1);
  });

  it("unknown plan → not-found", async () => {
    const h = makeHarness();
    expect(await codeOf(h.gate.applyChange(opCaller, "urn:infra-plane:plan:nope"))).toBe(
      "not-found",
    );
  });
});

describe("approve / reject refusals", () => {
  it.each(["approve", "reject"] as const)("%s by an agent → not-operator", async (verb) => {
    const h = makeHarness();
    const p = await pending(h);
    expect(await codeOf(h.gate[verb](agent, "Agent", p.id, p.version))).toBe("not-operator");
    expect((await h.gate.getPlan(p.id)).status).toBe("pending");
    const anon = await codeOf(h.gate[verb]({ kind: "anonymous" }, "x", p.id, p.version));
    expect(anon).toBe("not-operator");
  });

  it.each(["approve", "reject"] as const)(
    "%s with a stale planVersion → stale-version",
    async (verb) => {
      const h = makeHarness();
      const p = await pending(h);
      expect(await codeOf(h.gate[verb](operator, "Op", p.id, p.version + 1))).toBe("stale-version");
      expect(await codeOf(h.gate[verb](operator, "Op", p.id, p.version - 1))).toBe("stale-version");
      expect((await h.gate.getPlan(p.id)).status).toBe("pending");
      expect(await h.store.query("approval", {}, { limit: 10 })).toMatchObject({ items: [] });
    },
  );

  it.each(["approve", "reject"] as const)(
    "%s of a non-pending plan → not-pending",
    async (verb) => {
      const h = makeHarness();
      const approved = await planApproved(h, "vm.reboot", 101);
      expect(await codeOf(h.gate[verb](operator, "Op", approved.id, approved.version))).toBe(
        "not-pending",
      );
      const rej = await pending(h, "vm.reboot", 102);
      const rejected = await h.gate.reject(operator, "Op", rej.id, rej.version);
      expect(await codeOf(h.gate[verb](operator, "Op", rejected.id, rejected.version))).toBe(
        "not-pending",
      );
    },
  );

  it.each(["approve", "reject"] as const)("%s of an expired plan → expired", async (verb) => {
    const h = makeHarness();
    const p = await pending(h);
    h.advance(TTL_MS);
    expect(await codeOf(h.gate[verb](operator, "Op", p.id, p.version))).toBe("expired");
  });

  it("approve records one approval and moves the plan to approved", async () => {
    const h = makeHarness();
    const p = await pending(h);
    const a = await h.gate.approve(operator, "Op", p.id, p.version);
    expect(a.status).toBe("approved");
    expect(a.version).toBe(p.version + 1);
    expect(a.approvalId).not.toBeNull();
  });
});

describe("planChange refusals", () => {
  const cases: [string, (h: Harness) => Promise<unknown>, string][] = [
    ["bad action", (h) => pending(h, "vm.destroy"), "bad-input"],
    ["bad vmid (zero)", (h) => pending(h, "vm.start", 0), "bad-input"],
    ["bad vmid (fraction)", (h) => pending(h, "vm.start", 1.5), "bad-input"],
    ["unknown VM", (h) => pending(h, "vm.reboot", 999), "not-found"],
    ["bad timeoutSec", (h) => pending(h, "vm.reboot", 101, { timeoutSec: 0 }), "bad-input"],
    ["bad snapshot name", (h) => pending(h, "snapshot.create", 101, { name: "1bad" }), "bad-input"],
    [
      "snapshot name too long",
      (h) => pending(h, "snapshot.create", 101, { name: `a${"b".repeat(40)}` }),
      "bad-input",
    ],
    [
      "description over 1000",
      (h) => pending(h, "snapshot.create", 101, { name: "snap1", description: "x".repeat(1001) }),
      "bad-input",
    ],
    [
      "includeMemory not boolean",
      (h) => pending(h, "snapshot.create", 101, { name: "snap1", includeMemory: "yes" }),
      "bad-input",
    ],
    [
      "rollback to a missing snapshot",
      (h) => pending(h, "snapshot.rollback", 101, { name: "nope" }),
      "precheck-failed",
    ],
    [
      "duplicate snapshot name",
      async (h) => {
        h.hv.addSnapshot(101, "snap1");
        return pending(h, "snapshot.create", 101, { name: "snap1" });
      },
      "precheck-failed",
    ],
  ];
  it.each(cases)("%s", async (_n, run, code) => {
    const h = makeHarness();
    expect(await codeOf(run(h))).toBe(code);
    expect((await h.store.query("plan", {}, { limit: 10 })).items).toHaveLength(0);
  });

  it("unsupported capability, per action", async () => {
    const h = makeHarness();
    h.hv.caps = { ...h.hv.caps, power: { ...h.hv.caps.power, reboot: false } };
    expect(await codeOf(pending(h, "vm.reboot"))).toBe("unsupported");
    expect(await codeOf(pending(h, "vm.start", 102))).toBe("no error");
    h.hv.caps = { ...h.hv.caps, snapshots: { ...h.hv.caps.snapshots, rollback: false } };
    h.hv.addSnapshot(101, "snap1");
    expect(await codeOf(pending(h, "snapshot.rollback", 101, { name: "snap1" }))).toBe(
      "unsupported",
    );
  });

  it("vm.backup is refused as unsupported until an adapter reports backups.create", async () => {
    const h = makeHarness();
    expect(await codeOf(pending(h, "vm.backup"))).toBe("unsupported");
  });

  it("failed precheck passes the reason through", async () => {
    const h = makeHarness();
    h.hv.precheckResult = () => ({ ok: false, reason: "VM is locked (backup)" });
    await expect(pending(h)).rejects.toMatchObject({
      code: "precheck-failed",
      message: "VM is locked (backup)",
    });
  });

  it("the gate writes no audit entry for a refusal (the surface audits refusals)", async () => {
    const h = makeHarness();
    await codeOf(pending(h, "vm.destroy"));
    const p = await pending(h);
    await codeOf(h.gate.approve(agent, "A", p.id, p.version));
    await codeOf(h.gate.applyChange(agentCaller, p.id));
    expect(await h.auditEntries()).toHaveLength(0);
  });
});

describe("drift at apply", () => {
  const drifts: [string, (h: Harness) => void, string][] = [
    ["status change", (h) => h.hv.patchVm(101, { status: "stopped" }), "status"],
    ["lock", (h) => h.hv.patchVm(101, { lock: "backup" }), "lock"],
    ["rename", (h) => h.hv.patchVm(101, { name: "web2" }), "name"],
    ["config digest", (h) => h.hv.patchVm(101, { configDigest: "other" }), "configDigest"],
    ["VM gone", (h) => h.hv.removeVm(101), "missing"],
  ];
  it.each(drifts)("%s → drift, plan invalid, no action call", async (_n, mutate, field) => {
    const h = makeHarness();
    const p = await planApproved(h, "vm.reboot", 101);
    mutate(h);
    await expect(h.gate.applyChange(opCaller, p.id)).rejects.toMatchObject({ code: "drift" });
    await expect(h.gate.applyChange(opCaller, p.id)).rejects.toMatchObject({ code: "invalid" });
    const after = await h.gate.getPlan(p.id);
    expect(after.status).toBe("invalid");
    expect(after.outcomeMessage).toContain(field);
    expect(h.hv.calls).toHaveLength(0);
    expect(await h.auditEntries()).toHaveLength(0);
  });

  it("rollback: the target snapshot disappearing is drift", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const p = await planApproved(h, "snapshot.rollback", 101, { name: "snap1" });
    h.hv.snapshots.set(101, []);
    await expect(h.gate.applyChange(opCaller, p.id)).rejects.toMatchObject({ code: "drift" });
    expect((await h.gate.getPlan(p.id)).outcomeMessage).toContain("snapshotPresent");
    expect(h.hv.calls).toHaveLength(0);
  });
});
