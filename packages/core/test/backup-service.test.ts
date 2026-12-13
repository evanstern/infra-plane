import { describe, expect, it } from "vitest";
import { type BackupServiceOptions, createBackupService } from "../src/app/backups.js";
import type { InventoryService, InventorySnapshot } from "../src/app/inventory.js";
import type { SubjectsConfig } from "../src/domain/backups.js";
import { GateError } from "../src/domain/plan.js";
import type { RestoreProof } from "../src/domain/restore-proof.js";
import type { SubjectKey } from "../src/ports/backup-source.js";
import type { Vm } from "../src/ports/hypervisor.js";
import { agent, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubBackupSource, sourceBackup } from "./support/stub-backup-source.js";

const HOUR = 3_600_000;
const t0 = Date.parse("2026-06-10T12:00:00Z");

const vm = (vmid: number, name: string): Vm => ({
  ref: { node: "node-a", vmid },
  name,
  status: "running",
  lock: null,
  cpu: { used: 0, count: 1 },
  memory: { used: 0, max: 1 },
  disk: { used: null, max: 1 },
  uptimeSec: 0,
  configDigest: null,
  observedAt: new Date(t0),
});

const fakeInventory = (vms: Vm[], confirmed = true) => {
  const inv: InventoryService & { vms: Vm[]; confirmed: boolean } = {
    vms,
    confirmed,
    start: () => undefined,
    stop: () => undefined,
    snapshot: (): InventorySnapshot => ({
      nodes: [],
      vms: inv.vms,
      confirmedAt: inv.confirmed ? new Date(t0) : null,
      stale: !inv.confirmed,
    }),
    subscribe: () => () => undefined,
    refreshNow: async () => undefined,
  };
  return inv;
};

const config: SubjectsConfig = {
  defaults: { intervalHours: 24, graceRatio: 0.5 },
  services: [{ name: "db" }, { name: "cache", notBackedUp: "rebuilt" }],
};

const ago = (h: number) => new Date(t0 - h * HOUR);

const setup = (over: Partial<BackupServiceOptions> = {}) => {
  let now = t0;
  const hv = createStubBackupSource("hv");
  const arch = createStubBackupSource("arch", "archive");
  const inventory = fakeInventory([vm(101, "web"), vm(102, "app")]);
  const store = createMiniStore();
  hv.backups = [sourceBackup("hv:1", "vm:101", ago(2)), sourceBackup("hv:9", "vm:9999", ago(5))];
  arch.backups = [
    sourceBackup("db/1.tar", "service:db", ago(3)),
    sourceBackup("old/1.tar", "service:old", ago(4)),
  ];
  const svc = createBackupService({
    sources: [hv, arch],
    inventory,
    subjectsConfig: config,
    store,
    clock: () => new Date(now),
    ...over,
  });
  return { svc, hv, arch, inventory, store, advance: (ms: number) => (now += ms) };
};

const subjectOf = (svc: ReturnType<typeof setup>["svc"], key: string) =>
  svc.state().subjects.find((s) => s.subject.key === key);

const proofInput = (over: Record<string, unknown> = {}) => ({
  backupSourceName: "hv",
  backupId: "hv:1",
  performedAt: ago(1),
  restoredTo: "scratch",
  checks: "boots",
  outcome: "passed" as const,
  evidence: "ok",
  ...over,
});

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "none";
  } catch (e) {
    return e instanceof GateError ? e.code : `other:${String(e)}`;
  }
};

describe("polling", () => {
  it("is empty before the first read, then lists subjects from every source", async () => {
    const { svc } = setup();
    expect(svc.state().readAt).toBeNull();
    expect(svc.state().sources.map((s) => [s.name, s.reachable, s.lastReadAt])).toEqual([
      ["hv", false, null],
      ["arch", false, null],
    ]);
    await svc.refreshNow();
    const st = svc.state();
    expect(st.readAt).toEqual(new Date(t0));
    expect(st.sources.every((s) => s.reachable && s.error === null)).toBe(true);
    const keys = st.subjects.map((s) => `${s.subject.key}:${s.subject.origin}`).sort();
    expect(keys).toEqual([
      "service:cache:declared",
      "service:db:declared",
      "service:old:undeclared",
      "vm:101:inventory",
      "vm:102:inventory",
      "vm:9999:orphaned",
    ]);
    expect(subjectOf(svc, "vm:101")?.newest?.sourceName).toBe("hv");
    expect(subjectOf(svc, "vm:102")?.flags).toContain("no-backup");
    expect(subjectOf(svc, "service:cache")?.flags).toEqual([]);
    expect(subjectOf(svc, "service:old")?.flags).toEqual([]);
  });

  it("sorts flagged subjects first", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    const s = svc.state().subjects;
    expect(s[0]?.subject.key).toBe("vm:102");
    expect(s.at(-1)?.flags).toEqual([]);
  });

  it("does not call VM backups orphaned before the inventory has been read", async () => {
    const { svc, inventory } = setup();
    inventory.confirmed = false;
    inventory.vms = [];
    await svc.refreshNow();
    expect(svc.state().subjects.some((s) => s.subject.origin === "orphaned")).toBe(false);
  });

  it("joins a refresh already in flight", async () => {
    const { svc, hv } = setup();
    await Promise.all([svc.refreshNow(), svc.refreshNow()]);
    expect(hv.reads).toBe(1);
  });

  it("start() polls now and again on the timer", async () => {
    const timers: (() => void)[] = [];
    const { svc, hv } = setup({
      refreshSec: 60,
      setTimer: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimer: () => undefined,
    });
    svc.start();
    await svc.refreshNow();
    expect(hv.reads).toBe(1);
    expect(timers.length).toBeGreaterThan(0);
    timers.at(-1)?.();
    await svc.refreshNow();
    expect(hv.reads).toBe(2);
    svc.stop();
  });
});

describe("a source that fails", () => {
  it("keeps its last good backups, names the error and marks affected subjects stale", async () => {
    const { svc, hv, advance } = setup();
    await svc.refreshNow();
    advance(60_000);
    hv.down = true;
    await svc.refreshNow();
    const src = svc.state().sources.find((s) => s.name === "hv");
    expect(src).toMatchObject({ reachable: false, lastReadAt: new Date(t0) });
    expect(src?.error).toMatch(/cannot be read/);
    const web = subjectOf(svc, "vm:101");
    expect(web?.newest?.id).toBe("hv:1");
    expect(web?.stale).toBe(true);
    expect(subjectOf(svc, "service:db")?.stale).toBe(false);
    expect(svc.state().sources.find((s) => s.name === "arch")?.reachable).toBe(true);
  });

  it("marks a subject with no backups stale while any source is down", async () => {
    const { svc, hv } = setup();
    hv.down = true;
    await svc.refreshNow();
    expect(subjectOf(svc, "vm:102")?.stale).toBe(true);
    expect(svc.state().sources.find((s) => s.name === "hv")).toMatchObject({
      reachable: false,
      lastReadAt: null,
    });
  });

  it("recovers on the next good read", async () => {
    const { svc, hv } = setup();
    hv.down = true;
    await svc.refreshNow();
    hv.down = false;
    await svc.refreshNow();
    expect(svc.state().sources.every((s) => s.reachable && s.error === null)).toBe(true);
    expect(subjectOf(svc, "vm:101")?.stale).toBe(false);
  });
});

describe("subscribe", () => {
  it("emits on a change, not on an unchanged read, and stops after unsubscribe", async () => {
    const { svc, hv, advance } = setup();
    await svc.refreshNow();
    const seen: number[] = [];
    const off = svc.subscribe((s) => seen.push(s.subjects.length));
    advance(1000);
    await svc.refreshNow();
    expect(seen).toEqual([]); // same backups, only read times moved
    hv.backups.push(sourceBackup("hv:2", "vm:102", ago(1)));
    await svc.refreshNow();
    expect(seen).toHaveLength(1);
    hv.down = true;
    await svc.refreshNow();
    expect(seen).toHaveLength(2); // source went unreachable
    off();
    hv.down = false;
    await svc.refreshNow();
    expect(seen).toHaveLength(2);
  });

  it("a throwing listener does not stop the others", async () => {
    const { svc, hv } = setup();
    await svc.refreshNow();
    const seen: string[] = [];
    svc.subscribe(() => {
      throw new Error("boom");
    });
    svc.subscribe(() => seen.push("ok"));
    hv.backups.push(sourceBackup("hv:2", "vm:102", ago(1)));
    await svc.refreshNow();
    expect(seen).toEqual(["ok"]);
  });
});

describe("restore proofs", () => {
  it("recordProof appends a record and joins it to the subject", async () => {
    const { svc, store } = setup();
    await svc.refreshNow();
    const seen: unknown[] = [];
    svc.subscribe((s) => seen.push(s));
    const p = await svc.recordProof(operator, "vm:101", proofInput());
    expect(p).toMatchObject({
      subject: "vm:101",
      backupSourceName: "hv",
      backupId: "hv:1",
      author: { kind: "operator", actor: "op-1" },
      outcome: "passed",
    });
    expect(p.backupAt).toEqual(ago(2));
    const rows = await store.query<RestoreProof>(
      "restore-proof",
      { where: { subject: "vm:101" } },
      { limit: 10 },
    );
    expect(rows.items).toHaveLength(1);
    expect(subjectOf(svc, "vm:101")?.proof.newestPassed?.id).toBe(p.id);
    expect(subjectOf(svc, "vm:101")?.flags).not.toContain("unproven");
    expect(seen).toHaveLength(1);
  });

  it("loads existing proofs from the store on refresh", async () => {
    const a = setup();
    await a.svc.refreshNow();
    const p = await a.svc.recordProof(operator, "vm:101", proofInput());
    const b = createBackupService({
      sources: [a.hv, a.arch],
      inventory: a.inventory,
      subjectsConfig: config,
      store: a.store,
      clock: () => new Date(t0),
    });
    await b.refreshNow();
    expect(b.state().subjects.find((s) => s.subject.key === "vm:101")?.proof.newest?.id).toBe(p.id);
  });

  it("subject(key) lists proofs newest first and marks a pruned backup as gone", async () => {
    const { svc, hv } = setup();
    await svc.refreshNow();
    await svc.recordProof(operator, "vm:101", proofInput({ performedAt: ago(1.5) }));
    await svc.recordProof(operator, "vm:101", proofInput({ performedAt: ago(1) }));
    let d = await svc.subject("vm:101");
    expect(d.proofs.map((p) => p.backupGone)).toEqual([false, false]);
    expect(d.state.subject.key).toBe("vm:101");
    expect(d.recent.map((b) => b.id)).toEqual(["hv:1"]);
    hv.backups = hv.backups.filter((b) => b.id !== "hv:1");
    await svc.refreshNow();
    d = await svc.subject("vm:101");
    expect(d.proofs.every((p) => p.backupGone)).toBe(true);
    expect(d.proofs).toHaveLength(2); // the record stays (FR-020)
  });

  it("does not call a backup gone when its source has never been read", async () => {
    const a = setup();
    await a.svc.refreshNow();
    await a.svc.recordProof(operator, "vm:101", proofInput());
    a.hv.down = true;
    const b = createBackupService({
      sources: [a.hv, a.arch],
      inventory: a.inventory,
      subjectsConfig: config,
      store: a.store,
      clock: () => new Date(t0),
    });
    await b.refreshNow();
    const d = await b.subject("vm:101");
    expect(d.proofs[0]?.backupGone).toBe(false);
  });

  it("subject(key) refuses a bad key and an unknown subject", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    expect(await codeOf(svc.subject("nope"))).toBe("bad-input");
    expect(await codeOf(svc.subject("vm:4242"))).toBe("not-found");
  });

  it("refuses a non-operator with not-operator and writes nothing", async () => {
    const { svc, store } = setup();
    await svc.refreshNow();
    expect(await codeOf(svc.recordProof(agent, "vm:101", proofInput()))).toBe("not-operator");
    expect((await store.query("restore-proof", {}, { limit: 5 })).items).toHaveLength(0);
  });

  it("refuses a backup the source does not hold with bad-input", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    expect(
      await codeOf(svc.recordProof(operator, "vm:101", proofInput({ backupId: "gone" }))),
    ).toBe("bad-input");
  });

  it("refuses an unknown source, and a backup that belongs to another subject, with bad-input", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    expect(
      await codeOf(svc.recordProof(operator, "vm:101", proofInput({ backupSourceName: "nope" }))),
    ).toBe("bad-input");
    expect(await codeOf(svc.recordProof(operator, "vm:102", proofInput()))).toBe("bad-input");
  });

  it("refuses with unreachable when the source cannot be read", async () => {
    const { svc, hv } = setup();
    await svc.refreshNow();
    hv.down = true;
    expect(await codeOf(svc.recordProof(operator, "vm:101", proofInput()))).toBe("unreachable");
  });

  it("refuses performedAt in the future and before the backup", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    expect(
      await codeOf(
        svc.recordProof(operator, "vm:101", proofInput({ performedAt: new Date(t0 + HOUR) })),
      ),
    ).toBe("bad-input");
    expect(
      await codeOf(svc.recordProof(operator, "vm:101", proofInput({ performedAt: ago(3) }))),
    ).toBe("bad-input");
  });

  it("refuses a malformed key", async () => {
    const { svc } = setup();
    expect(await codeOf(svc.recordProof(operator, "web", proofInput()))).toBe("bad-input");
  });
});

describe("scheduled jobs (spec 109)", () => {
  const job = (id: string, subjects: SubjectKey[], enabled = true) => ({
    id,
    enabled,
    schedule: "02:00",
    storage: "backups",
    retention: "keep-last=3",
    subjects,
    selection: "list" as const,
  });
  const jobsOf = (key: string, svc: ReturnType<typeof setup>["svc"]) => subjectOf(svc, key)?.jobs;

  it("flags a VM the source lists as uncovered", async () => {
    const { svc, hv } = setup();
    hv.jobs = { jobs: [job("j1", ["vm:101"])], uncovered: ["vm:102"] };
    await svc.refreshNow();
    expect(subjectOf(svc, "vm:102")?.flags).toContain("unscheduled");
    expect(subjectOf(svc, "vm:101")?.flags).not.toContain("unscheduled");
  });

  it("flags a VM that only a disabled job lists", async () => {
    const { svc, hv } = setup();
    hv.jobs = {
      jobs: [job("j1", ["vm:101", "vm:102"]), job("j2", ["vm:102"], false)],
      uncovered: [],
    };
    await svc.refreshNow();
    expect(subjectOf(svc, "vm:102")?.flags).not.toContain("unscheduled");
    hv.jobs = { jobs: [job("j1", ["vm:101"]), job("j2", ["vm:102"], false)], uncovered: [] };
    await svc.refreshNow();
    expect(subjectOf(svc, "vm:102")?.flags).toContain("unscheduled");
    expect(jobsOf("vm:102", svc)?.map((j) => [j.id, j.enabled])).toEqual([["j2", false]]);
  });

  it("does not flag a covered VM and serves the covering jobs", async () => {
    const { svc, hv } = setup();
    hv.jobs = { jobs: [job("j1", ["vm:101", "vm:102"])], uncovered: [] };
    await svc.refreshNow();
    expect(subjectOf(svc, "vm:101")?.flags).not.toContain("unscheduled");
    expect(jobsOf("vm:101", svc)).toEqual([
      {
        id: "j1",
        sourceName: "hv",
        enabled: true,
        schedule: "02:00",
        storage: "backups",
        retention: "keep-last=3",
        selection: "list",
      },
    ]);
  });

  it("adds no flag and no jobs for a source without the jobs capability", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    expect(svc.state().subjects.some((s) => s.flags.includes("unscheduled"))).toBe(false);
    expect(svc.state().subjects.every((s) => s.jobs.length === 0)).toBe(true);
    expect(svc.state().sources.every((s) => !s.schedules)).toBe(true);
  });

  it("never flags a service or a VM that is not in the inventory", async () => {
    const { svc, hv } = setup();
    hv.jobs = { jobs: [], uncovered: [] };
    await svc.refreshNow();
    expect(subjectOf(svc, "service:db")?.flags).not.toContain("unscheduled");
    expect(subjectOf(svc, "vm:9999")?.flags).not.toContain("unscheduled");
    expect(subjectOf(svc, "vm:101")?.flags).toContain("unscheduled");
    expect(svc.state().sources.find((s) => s.name === "hv")?.schedules).toBe(true);
  });

  it("keeps the last jobs when a jobs read fails, and keeps the backups", async () => {
    const { svc, hv } = setup();
    hv.jobs = { jobs: [job("j1", ["vm:101"])], uncovered: ["vm:102"] };
    await svc.refreshNow();
    hv.jobsDown = true;
    await svc.refreshNow();
    expect(subjectOf(svc, "vm:102")?.flags).toContain("unscheduled");
    expect(jobsOf("vm:101", svc)).toHaveLength(1);
    expect(subjectOf(svc, "vm:101")?.newest?.id).toBe("hv:1");
    expect(svc.state().sources.find((s) => s.name === "hv")?.reachable).toBe(true);
  });
});
