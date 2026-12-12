// Spec 115 (ADR-0101): the gate asks the broker for a short-lived credential when it applies a VM
// plan, passes it to every hypervisor write of that apply, revokes it when the apply ends, and
// fails closed when it cannot issue. A broker that does not mint changes nothing (SC1). No value
// reaches a plan, an audit entry, a view or a log line (D8, SC6).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeBroker, type FakeBroker } from "../src/app/credentials/fake-broker.js";
import { type CredentialRecord, createCredentialService } from "../src/app/credentials/service.js";
import { createStaticBroker } from "../src/app/credentials/static-broker.js";
import type { Harness } from "./support/harness.js";
import { makeHarness, opCaller, operator, planApproved } from "./support/harness.js";
import { portError } from "./support/stub-hypervisor.js";

const credentialOfCalls = (h: Harness): (string | null)[] =>
  h.hv.calls.map(
    (c) => (c.args as { credential?: { id: string } } | undefined)?.credential?.id ?? null,
  );

/** A harness whose gate uses a service over a known fake broker. */
const build = (
  over: Parameters<typeof makeHarness>[0] = {},
  brokerOver?: { maxTtlSeconds?: number },
) => {
  const holder: { service?: ReturnType<typeof createCredentialService> } = {};
  const shared = {
    credentials: {
      issue: (i: Parameters<ReturnType<typeof createCredentialService>["issue"]>[0]) =>
        (holder.service as ReturnType<typeof createCredentialService>).issue(i),
      revoke: (
        c: Parameters<ReturnType<typeof createCredentialService>["revoke"]>[0],
        p: string | null,
      ) => (holder.service as ReturnType<typeof createCredentialService>).revoke(c, p),
    },
    ...over,
  };
  const h = makeHarness(shared);
  const broker: FakeBroker = createFakeBroker({ kind: "proxmox", clock: h.now, ...brokerOver });
  holder.service = createCredentialService({
    store: h.store,
    audit: h.audit,
    clock: h.now,
    brokers: [{ broker, root: { source: "env", name: "pve-root" } }],
  });
  return { h, broker, service: holder.service };
};

describe("applying with a minting broker", () => {
  it("passes one credential to the write, revokes it after, and audits its id", async () => {
    const { h, broker, service } = build();
    // 102 is stopped and 101 is running: use the stopped VM for start.
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.outcome).toBe("succeeded");
    expect(credentialOfCalls(h)).toEqual(["fake-proxmox-1"]);
    // The broker was asked for this VM, with a lifetime of the step deadline plus a minute, at most 15.
    expect(broker.requests).toHaveLength(1);
    expect(broker.requests[0]).toMatchObject({
      target: { kind: "proxmox", paths: ["/vms/102"] },
      planId: plan.id,
      ttlSeconds: 900,
    });
    // Revoked before the plan reads applied.
    expect(broker.live()).toEqual([]);
    expect(broker.revoked()).toEqual(["fake-proxmox-1"]);

    const entries = await h.auditEntries();
    const intent = entries.find((e) => e.tool === "apply_change.intent");
    const outcome = entries.find((e) => e.tool === "apply_change.outcome");
    const expected = {
      id: "fake-proxmox-1",
      kind: "proxmox",
      expiresAt: new Date(Date.parse("2026-01-01T00:00:00.000Z") + 900_000).toISOString(),
    };
    expect((intent?.args as { credential?: unknown } | undefined)?.credential).toMatchObject({
      id: expected.id,
      kind: "proxmox",
    });
    expect((outcome?.args as { credential?: unknown } | undefined)?.credential).toMatchObject({
      id: expected.id,
      kind: "proxmox",
    });
    expect(
      Date.parse(
        (outcome?.args as { credential: { expiresAt: string } } | undefined)?.credential
          .expiresAt ?? "",
      ),
    ).toBeGreaterThan(Date.parse("2026-01-01T00:00:00.000Z"));

    const view = await service.view();
    expect(view.recent).toHaveLength(1);
    expect(view.recent[0]).toMatchObject({
      id: "fake-proxmox-1",
      planId: plan.id,
      state: "revoked",
    });
  });

  it("revokes when the write fails", async () => {
    const { h, broker } = build();
    h.hv.failAction("start", portError("Forbidden", "no"));
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.outcome).toBe("failed");
    expect(broker.live()).toEqual([]);
    expect(broker.revoked()).toHaveLength(1);
  });

  it("revokes when the task ends failed", async () => {
    const { h, broker } = build();
    h.hv.script({ final: "failed", message: "task error" });
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.outcome).toBe("failed");
    expect(broker.live()).toEqual([]);
  });

  it("uses a credential for every step of a plan and replaces one that is about to end", async () => {
    // A broker that gives forty seconds, and a first step that takes fifteen: the credential has
    // under thirty seconds left when the second write comes, so the gate asks for another.
    const { h, broker } = build({ pollMs: 15_000 }, { maxTtlSeconds: 40 });
    h.hv.script({ runs: 1 });
    h.hv.addSnapshot(101, "snap1");
    const plan = await planApproved(h, "snapshot.rollback", 101, { name: "snap1" });
    expect(plan.steps).toHaveLength(2);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.outcome).toBe("succeeded");
    expect(credentialOfCalls(h)).toEqual(["fake-proxmox-1", "fake-proxmox-2"]);
    expect(broker.live()).toEqual([]);
    expect(broker.revoked()).toEqual(["fake-proxmox-1", "fake-proxmox-2"]);
    // The audit entry names the first.
    const outcome = (await h.auditEntries()).find((e) => e.tool === "apply_change.outcome");
    expect((outcome?.args as { credential: { id: string } } | undefined)?.credential.id).toBe(
      "fake-proxmox-1",
    );
  });

  it("asks for the VM's path only, and adds the storage of a backup", async () => {
    const { h, broker } = build({ backupDefaultStorage: "backup-store" });
    h.hv.caps = { ...h.hv.caps, backups: { list: true, create: true } };
    const plan = await planApproved(h, "vm.backup", 101);
    await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(broker.requests[0]?.target).toEqual({
      kind: "proxmox",
      paths: ["/vms/101", "/storage/backup-store"],
    });
  });

  it("gives the disk-grow write a credential too", async () => {
    const { h, broker } = build({ diskCeilingGiB: 200 });
    h.hv.caps = { ...h.hv.caps, resources: true, resizeDisk: true };
    h.hv.resources.set(101, {
      ref: { node: "node-a", vmid: 101 },
      cores: 2,
      sockets: 1,
      memoryMiB: 4096,
      balloonMiB: null,
      disks: [{ id: "scsi0", sizeGiB: 40, storage: "local", bus: "scsi" }],
      devices: [],
      readAt: new Date(0),
    });
    const p = await h.gate.planChange(opCaller, {
      action: "vm.disk.grow",
      vmid: 101,
      params: { disk: "scsi0", newSizeGiB: 60 },
    });
    const a = await h.gate.approve(operator, "Op", p.id, p.version);
    const done = await h.gate.applyChange(opCaller, a.id, { waitSec: 5 });
    expect(done.outcome).toBe("succeeded");
    expect(credentialOfCalls(h)).toEqual(["fake-proxmox-1"]);
    expect(broker.live()).toEqual([]);
  });
});

describe("failing closed", () => {
  it("ends the apply failed with credentials.unavailable and makes no write", async () => {
    const { h, broker } = build();
    broker.failIssue = true;
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("failed");
    expect(done.outcomeMessage).toContain("credentials.unavailable");
    expect(done.steps.every((s) => s.status === "skipped")).toBe(true);
    expect(h.hv.calls).toEqual([]);
    const outcome = (await h.auditEntries()).find((e) => e.tool === "apply_change.outcome");
    expect(outcome).toMatchObject({ outcome: "failed" });
    expect(outcome?.reason).toContain("credentials.unavailable");
    // No intent entry: nothing was going to run.
    expect((await h.auditEntries()).some((e) => e.tool === "apply_change.intent")).toBe(false);
  });

  it("audits a revoke that fails and leaves it open for the retry job", async () => {
    const { h, broker, service } = build();
    broker.failRevoke = true;
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    // The apply itself is judged by the write, not by the cleanup.
    expect(done.outcome).toBe("succeeded");
    expect(broker.live()).toEqual(["fake-proxmox-1"]);
    expect(
      (await h.auditEntries()).some(
        (e) => e.tool === "credentials.revoke_failed" && e.planId === plan.id,
      ),
    ).toBe(true);
    const open = (
      await h.store.query<CredentialRecord>("credential", { where: { open: true } }, { limit: 5 })
    ).items;
    expect(open).toHaveLength(1);
    broker.failRevoke = false;
    expect((await service.retryRevocations()).revoked).toBe(1);
    expect(broker.live()).toEqual([]);
  });
});

describe("a broker that does not mint (the default)", () => {
  it("passes no credential and adds nothing to the audit entries (SC1)", async () => {
    const h0 = makeHarness();
    const service = createCredentialService({
      store: h0.store,
      audit: h0.audit,
      clock: h0.now,
      brokers: [
        { broker: createStaticBroker({ kind: "proxmox", read: () => "configured" }), root: null },
      ],
    });
    const h = makeHarness({ credentials: service });
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.outcome).toBe("succeeded");
    expect(h.hv.calls).toEqual([
      { action: "start", ref: { node: "node-a", vmid: 102 }, args: undefined },
    ]);
    for (const e of await h.auditEntries()) {
      expect(JSON.stringify(e)).not.toContain("credential");
    }
  });
});

describe("no value reaches an output (D8, SC6)", () => {
  const logs: string[] = [];
  beforeEach(() => {
    for (const m of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
        logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
      });
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    logs.length = 0;
  });

  it("keeps the fake value out of plans, audit entries, records, views and the log", async () => {
    const { h, broker, service } = build();
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    expect(done.outcome).toBe("succeeded");
    const id = broker.requests.length > 0 ? "fake-proxmox-1" : "";
    const value = broker.valueOf(id);
    expect(value).toBeDefined();
    if (value === undefined) return;

    const everything = JSON.stringify({
      plan: await h.gate.getPlan(plan.id),
      done,
      plans: await h.gate.listPlans({}, { limit: 50 }),
      audit: await h.auditEntries(),
      credentials: (await h.store.query("credential", {}, { limit: 50 })).items,
      view: await service.view(),
      taskLog: await h.gate.taskLog(plan.id).catch(() => null),
      calls: h.hv.calls,
      logs,
    });
    expect(everything).not.toContain(value);
    // The id is there, so the check proves something.
    expect(everything).toContain(id);
  });

  it("keeps it out even when the apply fails", async () => {
    const { h, broker, service } = build();
    h.hv.failAction("start", portError("Forbidden", "no"));
    const plan = await planApproved(h, "vm.start", 102);
    const done = await h.gate.applyChange(opCaller, plan.id, { waitSec: 5 });
    const value = broker.valueOf("fake-proxmox-1");
    expect(value).toBeDefined();
    const everything = JSON.stringify({
      done,
      audit: await h.auditEntries(),
      view: await service.view(),
      logs,
    });
    expect(everything).not.toContain(value as string);
  });
});
