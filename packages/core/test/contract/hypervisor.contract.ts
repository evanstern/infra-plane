import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type HypervisorAction,
  type HypervisorPort,
  PortError,
  type PortErrorCode,
  type TaskRef,
  type TaskState,
  type VmRef,
} from "../../src/index.js";

export interface HypervisorContractFixtures {
  running: VmRef;
  stopped: VmRef;
  /** Running VM whose graceful shutdown never completes. */
  ignoresShutdown: VmRef;
  noSnapshotStorage: VmRef;
  memoryBlocked: VmRef;
  locked: VmRef;
  missing: VmRef;
  /** A VM template the adapter lists, when it can list templates (spec 076). */
  template?: VmRef;
}

export interface HypervisorContractHarness {
  hv: HypervisorPort;
  fixtures: HypervisorContractFixtures;
  /** Resolves with the final task state (status is never "running"). */
  waitForTask(task: TaskRef): Promise<TaskState>;
  cleanup(): Promise<void>;
}

export const hypervisorContract = (
  name: string,
  setup: () => Promise<HypervisorContractHarness>,
  opts: { readOnly?: boolean } = {},
): void => {
  const write = opts.readOnly ? it.skip : it;

  describe(`hypervisor contract: ${name}`, () => {
    let h: HypervisorContractHarness;
    beforeEach(async () => {
      h = await setup();
    });
    afterEach(async () => {
      await h.cleanup();
    });

    const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
      const err = await p.then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe(code);
    };

    const statusOf = async (ref: VmRef) => (await h.hv.getVm(ref))?.status;

    const runOk = async (task: TaskRef): Promise<void> => {
      const state = await h.waitForTask(task);
      expect(state.status).toBe("ok");
    };

    it("1. listVms returns QEMU VMs with well-formed fields", async () => {
      const vms = await h.hv.listVms();
      const keys = vms.map((v) => `${v.ref.node}/${v.ref.vmid}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const ref of [h.fixtures.running, h.fixtures.stopped]) {
        expect(keys).toContain(`${ref.node}/${ref.vmid}`);
      }
      for (const vm of vms) {
        expect(["running", "stopped", "paused", "unknown"]).toContain(vm.status);
        expect(vm.configDigest).toBeNull();
        expect(vm.disk.max).toBeGreaterThanOrEqual(0);
      }
    });

    it("2. getVm returns null for a missing VM and matches listVms otherwise", async () => {
      expect(await h.hv.getVm(h.fixtures.missing)).toBeNull();
      const vm = await h.hv.getVm(h.fixtures.running);
      expect(vm).not.toBeNull();
      const listed = (await h.hv.listVms()).find(
        (v) => v.ref.vmid === h.fixtures.running.vmid && v.ref.node === h.fixtures.running.node,
      );
      expect(listed).toBeDefined();
      expect(vm?.name).toBe(listed?.name);
      expect(vm?.status).toBe(listed?.status);
      expect(vm?.lock).toBe(listed?.lock);
      expect(vm?.cpu.count).toBe(listed?.cpu.count);
      expect(vm?.memory.max).toBe(listed?.memory.max);
      expect(vm?.disk).toEqual(listed?.disk);
      if (h.hv.capabilities().configDigest) {
        expect(typeof vm?.configDigest).toBe("string");
        expect(vm?.configDigest?.length).toBeGreaterThan(0);
      } else {
        expect(vm?.configDigest).toBeNull();
      }
    });

    write("3. each action reaches ok and the VM reaches the expected state", async () => {
      const { hv, fixtures } = h;
      await runOk(await hv.start(fixtures.stopped));
      expect(await statusOf(fixtures.stopped)).toBe("running");
      await runOk(await hv.reboot(fixtures.stopped, { timeoutSec: 30 }));
      expect(await statusOf(fixtures.stopped)).toBe("running");
      await runOk(await hv.shutdown(fixtures.stopped, { timeoutSec: 30 }));
      expect(await statusOf(fixtures.stopped)).toBe("stopped");
      await runOk(
        await hv.createSnapshot(fixtures.stopped, {
          name: "contract-a",
          description: "contract",
          includeMemory: false,
        }),
      );
      await runOk(await hv.rollback(fixtures.stopped, { name: "contract-a" }));
      expect(await statusOf(fixtures.stopped)).toBe("stopped");
    });

    write("4. shutdown on a VM that ignores it ends failed and leaves it running", async () => {
      const { hv, fixtures } = h;
      const task = await hv.shutdown(fixtures.ignoresShutdown, { timeoutSec: 5 });
      const state = await h.waitForTask(task);
      expect(state.status).toBe("failed");
      expect(await statusOf(fixtures.ignoresShutdown)).toBe("running");
    });

    write("5. createSnapshot then listSnapshots shows description and memory flag", async () => {
      const { hv, fixtures } = h;
      await runOk(
        await hv.createSnapshot(fixtures.running, {
          name: "with-mem",
          description: "has memory",
          includeMemory: true,
        }),
      );
      await runOk(
        await hv.createSnapshot(fixtures.running, {
          name: "no-mem",
          description: "no memory",
          includeMemory: false,
        }),
      );
      const snaps = await hv.listSnapshots(fixtures.running);
      expect(snaps.map((s) => s.name)).not.toContain("current");
      const withMem = snaps.find((s) => s.name === "with-mem");
      const noMem = snaps.find((s) => s.name === "no-mem");
      expect(withMem?.description).toBe("has memory");
      expect(withMem?.includesMemory).toBe(true);
      expect(noMem?.description).toBe("no memory");
      expect(noMem?.includesMemory).toBe(false);
    });

    write("6. rollback restores state: stopped without memory, running with memory", async () => {
      const { hv, fixtures } = h;
      await runOk(
        await hv.createSnapshot(fixtures.running, {
          name: "plain",
          description: "",
          includeMemory: false,
        }),
      );
      await runOk(
        await hv.createSnapshot(fixtures.running, {
          name: "live",
          description: "",
          includeMemory: true,
        }),
      );
      await runOk(await hv.rollback(fixtures.running, { name: "plain" }));
      expect(await statusOf(fixtures.running)).toBe("stopped");
      await runOk(await hv.rollback(fixtures.running, { name: "live" }));
      expect(await statusOf(fixtures.running)).toBe("running");
    });

    write("6b. deleteSnapshot removes the snapshot and the task reaches ok", async () => {
      const { hv, fixtures } = h;
      if (!hv.capabilities().snapshots.delete) return;
      for (const name of ["del-a", "del-b"]) {
        await runOk(
          await hv.createSnapshot(fixtures.stopped, {
            name,
            description: "",
            includeMemory: false,
          }),
        );
      }
      await runOk(await hv.deleteSnapshot(fixtures.stopped, { name: "del-a" }));
      expect((await hv.listSnapshots(fixtures.stopped)).map((s) => s.name)).toEqual(["del-b"]);
      await runOk(await hv.deleteSnapshot(fixtures.stopped, { name: "del-b" }));
      expect(await hv.listSnapshots(fixtures.stopped)).toEqual([]);
    });

    write("7. taskLog returns every line exactly once across repeated calls", async () => {
      const { hv, fixtures } = h;
      const task = await hv.start(fixtures.stopped);
      const seen: number[] = [];
      let from = 0;
      for (let i = 0; i < 2000; i++) {
        const page = await hv.taskLog(task, { fromLine: from });
        for (const line of page.lines) seen.push(line.n);
        expect(page.nextLine).toBeGreaterThanOrEqual(from);
        from = page.nextLine;
        if ((await hv.taskStatus(task)).status !== "running") break;
        await new Promise((r) => setTimeout(r, 5));
      }
      expect((await h.waitForTask(task)).status).toBe("ok");
      const last = await hv.taskLog(task, { fromLine: from });
      for (const line of last.lines) seen.push(line.n);
      from = last.nextLine;
      expect(new Set(seen).size).toBe(seen.length);
      expect([...seen].sort((a, b) => a - b)).toEqual(seen);
      const full = await hv.taskLog(task, { fromLine: 0 });
      expect(seen).toEqual(full.lines.map((l) => l.n));
      expect(from).toBe(full.nextLine);
      expect((await hv.taskLog(task, { fromLine: from })).lines).toEqual([]);
    });

    describe("8. precheck refusals", () => {
      const refuses = async (ref: VmRef, action: HypervisorAction): Promise<void> => {
        const result = await h.hv.precheck(ref, action);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
      };
      const snap = (n: string, includeMemory = false): HypervisorAction => ({
        kind: "snapshot.create",
        name: n,
        description: "",
        includeMemory,
      });

      it("refuses snapshot names that break the name rule", async () => {
        await refuses(h.fixtures.running, snap("1leading-digit"));
        await refuses(h.fixtures.running, snap("a".repeat(41)));
        await refuses(h.fixtures.running, snap("has space"));
        await refuses(h.fixtures.running, snap(""));
        expect((await h.hv.precheck(h.fixtures.running, snap("a".repeat(40)))).ok).toBe(true);
        expect((await h.hv.precheck(h.fixtures.running, snap("good-name_1"))).ok).toBe(true);
      });

      it("refuses a memory snapshot where the configuration blocks it", async () => {
        await refuses(h.fixtures.memoryBlocked, snap("mem-snap", true));
        expect((await h.hv.precheck(h.fixtures.memoryBlocked, snap("plain-snap", false))).ok).toBe(
          true,
        );
      });

      it("refuses every action on a locked VM", async () => {
        const actions: HypervisorAction[] = [
          { kind: "vm.start" },
          { kind: "vm.shutdown" },
          { kind: "vm.reboot" },
          snap("locked-snap"),
          { kind: "snapshot.rollback", name: "whatever" },
        ];
        for (const a of actions) await refuses(h.fixtures.locked, a);
      });

      const del = (name: string): HypervisorAction => ({ kind: "snapshot.delete", name });
      it("snapshot.delete: refuses an unknown name, the current state and a locked VM", async (ctx) => {
        if (!h.hv.capabilities().snapshots.delete) ctx.skip();
        await refuses(h.fixtures.running, del("never-taken"));
        await refuses(h.fixtures.running, del("current"));
        await refuses(h.fixtures.locked, del("whatever"));
      });

      it("snapshot.delete: accepts a name that exists", async (ctx) => {
        if (opts.readOnly || !h.hv.capabilities().snapshots.delete) ctx.skip();
        await runOk(
          await h.hv.createSnapshot(h.fixtures.stopped, {
            name: "pre-del",
            description: "",
            includeMemory: false,
          }),
        );
        expect((await h.hv.precheck(h.fixtures.stopped, del("pre-del"))).ok).toBe(true);
      });

      it("refuses a snapshot on storage without snapshot support", async () => {
        await refuses(h.fixtures.noSnapshotStorage, snap("no-storage"));
      });
    });

    // Backup cases skip when the adapter reports the capability false (spec 030), and the
    // cases that write skip on a read-only run.
    describe("10. backups", () => {
      const gated = (
        title: string,
        needs: "list" | "create",
        writes: boolean,
        fn: () => Promise<void>,
      ): void => {
        it(title, async (ctx) => {
          if (writes && opts.readOnly) ctx.skip();
          if (!h.hv.capabilities().backups[needs]) ctx.skip();
          await fn();
        });
      };

      gated("lists backups with well-formed fields", "list", false, async () => {
        const backups = await h.hv.listBackups();
        for (const b of backups) {
          expect(b.id.length).toBeGreaterThan(0);
          expect(Number.isInteger(b.vmid)).toBe(true);
          expect(b.node.length).toBeGreaterThan(0);
          expect(b.storage.length).toBeGreaterThan(0);
          expect(b.at).toBeInstanceOf(Date);
          expect(["ok", "failed"]).toContain(b.outcome);
          expect([null, "ok", "failed"]).toContain(b.verification);
          if (b.sizeBytes !== null) expect(b.sizeBytes).toBeGreaterThanOrEqual(0);
        }
        expect(new Set(backups.map((b) => b.id)).size).toBe(backups.length);
      });

      gated("starts a backup and waits for its task", "create", true, async () => {
        const ref = h.fixtures.running;
        const storage = (await h.hv.listBackups())[0]?.storage ?? "backups";
        const pre = await h.hv.precheck(ref, {
          kind: "vm.backup",
          storage,
          mode: "snapshot",
          compress: "zstd",
        });
        expect(pre.ok).toBe(true);
        const task = await h.hv.backup(ref, { storage, mode: "snapshot", compress: "zstd" });
        await runOk(task);
        expect(await statusOf(ref)).toBe("running");
      });

      gated("refuses a backup of a locked VM", "create", true, async () => {
        const result = await h.hv.precheck(h.fixtures.locked, {
          kind: "vm.backup",
          storage: "backups",
          mode: "snapshot",
          compress: "zstd",
        });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
      });
    });

    // Resource, metrics, resize and console cases skip when the adapter reports the capability
    // false (spec 062); the cases that write or open a session also skip on a read-only run.
    // Templates, storages and bridges (spec 076, ADR-0064): read only; cases skip when the adapter
    // reports the capability false, and a call with the capability false throws Invalid.
    describe("12. templates, storages and bridges", () => {
      it("listTemplates returns well-formed templates that listVms excludes", async (ctx) => {
        if (h.hv.capabilities().templates !== true) ctx.skip();
        const templates = (await h.hv.listTemplates?.()) ?? [];
        const keys = templates.map((t) => `${t.node}/${t.vmid}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const t of templates) {
          expect(t.name.length).toBeGreaterThan(0);
          expect(t.vmid).toBeGreaterThan(0);
          expect(t.clones === null || t.clones.every((c) => Number.isInteger(c))).toBe(true);
        }
        const vmKeys = (await h.hv.listVms()).map((v) => `${v.ref.node}/${v.ref.vmid}`);
        for (const k of keys) expect(vmKeys).not.toContain(k);
        if (h.fixtures.template) {
          expect(keys).toContain(`${h.fixtures.template.node}/${h.fixtures.template.vmid}`);
        }
      });

      it("listStorages returns storages with content kinds, unique per node", async (ctx) => {
        if (h.hv.capabilities().storages !== true) ctx.skip();
        const storages = (await h.hv.listStorages?.()) ?? [];
        const keys = storages.map((x) => `${x.node}/${x.id}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const x of storages) {
          expect(x.id.length).toBeGreaterThan(0);
          expect(x.content.every((c) => c.length > 0)).toBe(true);
        }
      });

      it("listBridges returns bridges, unique per node", async (ctx) => {
        if (h.hv.capabilities().bridges !== true) ctx.skip();
        const bridges = (await h.hv.listBridges?.()) ?? [];
        const keys = bridges.map((x) => `${x.node}/${x.name}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const b of bridges) expect(b.name.length).toBeGreaterThan(0);
      });

      it("backup jobs are well formed when the capability is true", async (ctx) => {
        if (h.hv.capabilities().backupJobs !== true) ctx.skip();
        const res = await h.hv.listBackupJobs?.();
        expect(res).toBeDefined();
        if (!res) return;
        const ids = res.jobs.map((j) => j.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const j of res.jobs) {
          expect(j.id.length).toBeGreaterThan(0);
          expect(typeof j.enabled).toBe("boolean");
          expect(j.schedule.length).toBeGreaterThan(0);
          expect(["all", "list", "pool", "other"]).toContain(j.selection);
          for (const v of j.vmids) expect(Number.isInteger(v)).toBe(true);
        }
        for (const v of res.uncovered) expect(Number.isInteger(v)).toBe(true);
      });

      it("guest NICs carry lower-case colon MACs and unique (vmid, mac) pairs when the capability is true", async (ctx) => {
        if (h.hv.capabilities().guestNics !== true) ctx.skip();
        const nics = (await h.hv.guestNics?.()) ?? [];
        const keys = nics.map((n) => `${n.vmid}/${n.mac}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const n of nics) {
          expect(n.mac).toMatch(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/);
          expect(Number.isInteger(n.vmid)).toBe(true);
          for (const ip of n.ips) expect(ip).not.toContain("/");
        }
      });

      it("listBackupJobs with the capability false is absent or throws Invalid", async () => {
        if (h.hv.capabilities().backupJobs === true || h.hv.listBackupJobs === undefined) return;
        await expectPortError(h.hv.listBackupJobs(), "Invalid");
      });

      it("a method whose capability is false is absent or throws Invalid", async () => {
        const caps = h.hv.capabilities();
        const calls: [
          string,
          "templates" | "storages" | "bridges",
          (() => Promise<unknown>) | undefined,
        ][] = [
          ["listTemplates", "templates", h.hv.listTemplates?.bind(h.hv)],
          ["listStorages", "storages", h.hv.listStorages?.bind(h.hv)],
          ["listBridges", "bridges", h.hv.listBridges?.bind(h.hv)],
        ];
        for (const [, cap, fn] of calls) {
          if (caps[cap] === true || fn === undefined) continue;
          await expectPortError(fn(), "Invalid");
        }
      });
    });

    describe("11. resources, metrics, resize and console", () => {
      type Cap = "resources" | "metrics" | "resizeDisk" | "console" | "load" | "nodeMetrics";
      const gated = (title: string, needs: Cap, writes: boolean, fn: () => Promise<void>): void => {
        it(title, async (ctx) => {
          if (writes && opts.readOnly) ctx.skip();
          if (h.hv.capabilities()[needs] !== true) ctx.skip();
          await fn();
        });
      };
      const decode = (data: Uint8Array): string => new TextDecoder().decode(data);

      gated("vmResources reports well-formed allocation", "resources", false, async () => {
        const res = await h.hv.vmResources?.(h.fixtures.running);
        expect(res).toBeDefined();
        if (!res) return;
        expect(res.ref).toEqual(h.fixtures.running);
        expect(res.cores).toBeGreaterThan(0);
        expect(res.sockets).toBeGreaterThan(0);
        expect(res.memoryMiB).toBeGreaterThan(0);
        if (res.balloonMiB !== null) expect(res.balloonMiB).toBeGreaterThanOrEqual(0);
        expect(res.readAt).toBeInstanceOf(Date);
        const ids = res.disks.map((d) => d.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const d of res.disks) {
          expect(d.id.length).toBeGreaterThan(0);
          expect(d.sizeGiB).toBeGreaterThan(0);
          expect(d.bus.length).toBeGreaterThan(0);
        }
        for (const dev of res.devices) {
          expect(["gpu", "usb", "other"]).toContain(dev.kind);
          expect(dev.name.length).toBeGreaterThan(0);
        }
      });

      gated("vmResources on a missing VM throws NotFound", "resources", false, async () => {
        await expectPortError((async () => h.hv.vmResources?.(h.fixtures.missing))(), "NotFound");
      });

      gated(
        "vmMetrics returns ordered points in range per timeframe",
        "metrics",
        false,
        async () => {
          for (const timeframe of ["hour", "day", "week"] as const) {
            const m = await h.hv.vmMetrics?.(h.fixtures.running, timeframe);
            expect(m?.timeframe).toBe(timeframe);
            expect(m?.readAt).toBeInstanceOf(Date);
            const points = m?.points ?? [];
            for (let i = 1; i < points.length; i++) {
              expect(points[i]?.at.getTime()).toBeGreaterThanOrEqual(
                points[i - 1]?.at.getTime() ?? 0,
              );
            }
            for (const p of points) {
              for (const pct of [p.cpuPct, p.memPct]) {
                if (pct !== null) {
                  expect(pct).toBeGreaterThanOrEqual(0);
                  expect(pct).toBeLessThanOrEqual(100);
                }
              }
              for (const bps of [p.diskReadBps, p.diskWriteBps, p.netInBps, p.netOutBps]) {
                if (bps !== null) expect(bps).toBeGreaterThanOrEqual(0);
              }
            }
          }
        },
      );

      gated("vmMetrics on a missing VM throws NotFound", "metrics", false, async () => {
        await expectPortError(
          (async () => h.hv.vmMetrics?.(h.fixtures.missing, "day"))(),
          "NotFound",
        );
      });

      gated(
        "currentLoad reports one well-formed sample per entity (spec 106)",
        "load",
        false,
        async () => {
          const samples = (await h.hv.currentLoad?.(new Date(Date.now() + 60_000))) ?? [];
          expect(samples.length).toBeGreaterThan(0);
          expect(samples.some((s) => s.entity.startsWith("node:"))).toBe(true);
          const seen = new Set<string>();
          for (const s of samples) {
            expect(s.entity).toMatch(/^(node:.+|vm:\d+)$/);
            expect(seen.has(s.entity)).toBe(false);
            seen.add(s.entity);
            expect(s.name.length).toBeGreaterThan(0);
            expect(["up", "down", "paused", "unknown"]).toContain(s.status);
            expect(s.at).toBeInstanceOf(Date);
            for (const pct of [s.cpuPct, s.memPct, s.diskPct]) {
              if (pct !== null) {
                expect(pct).toBeGreaterThanOrEqual(0);
                expect(pct).toBeLessThanOrEqual(100);
              }
            }
          }
        },
      );

      gated(
        "currentLoad with a deadline already past throws Unreachable",
        "load",
        false,
        async () => {
          await expectPortError(
            (async () => h.hv.currentLoad?.(new Date(Date.now() - 1000)))(),
            "Unreachable",
          );
        },
      );

      gated(
        "nodeResources reports well-formed allocation (spec 106)",
        "nodeMetrics",
        false,
        async () => {
          const node = h.fixtures.running.node;
          const res = await h.hv.nodeResources?.(node);
          expect(res?.node).toBe(node);
          expect(res?.cores).toBeGreaterThan(0);
          expect(res?.sockets).toBeGreaterThan(0);
          expect(res?.memoryMiB).toBeGreaterThan(0);
          expect(res?.uptimeSec).toBeGreaterThanOrEqual(0);
          expect(res?.readAt).toBeInstanceOf(Date);
        },
      );

      gated(
        "nodeMetrics returns ordered points in range per timeframe (spec 106)",
        "nodeMetrics",
        false,
        async () => {
          const node = h.fixtures.running.node;
          for (const timeframe of ["hour", "day", "week"] as const) {
            const m = await h.hv.nodeMetrics?.(node, timeframe);
            expect(m?.node).toBe(node);
            expect(m?.timeframe).toBe(timeframe);
            expect(m?.readAt).toBeInstanceOf(Date);
            const points = m?.points ?? [];
            expect(points.length).toBeGreaterThan(0);
            for (let i = 1; i < points.length; i++) {
              expect(points[i]?.at.getTime()).toBeGreaterThanOrEqual(
                points[i - 1]?.at.getTime() ?? 0,
              );
            }
            for (const p of points) {
              for (const pct of [p.cpuPct, p.memPct]) {
                if (pct !== null) {
                  expect(pct).toBeGreaterThanOrEqual(0);
                  expect(pct).toBeLessThanOrEqual(100);
                }
              }
            }
          }
        },
      );

      gated(
        "nodeResources and nodeMetrics on an unknown node throw NotFound",
        "nodeMetrics",
        false,
        async () => {
          await expectPortError((async () => h.hv.nodeResources?.("no-such-node"))(), "NotFound");
          await expectPortError(
            (async () => h.hv.nodeMetrics?.("no-such-node", "day"))(),
            "NotFound",
          );
        },
      );

      gated(
        "resizeDisk grows to an absolute size and refuses a shrink",
        "resizeDisk",
        true,
        async () => {
          const ref = h.fixtures.running;
          const before = (await h.hv.vmResources?.(ref))?.disks[0];
          expect(before).toBeDefined();
          if (!before) return;
          const target = before.sizeGiB + 2;
          await runOk((await h.hv.resizeDisk?.(ref, before.id, target)) ?? "");
          const after = (await h.hv.vmResources?.(ref))?.disks.find((d) => d.id === before.id);
          expect(after?.sizeGiB).toBe(target);
          await expectPortError(
            (async () => h.hv.resizeDisk?.(ref, before.id, before.sizeGiB))(),
            "Invalid",
          );
          await expectPortError(
            (async () => h.hv.resizeDisk?.(ref, "no-such-disk", target + 1))(),
            "NotFound",
          );
          await expectPortError(
            (async () => h.hv.resizeDisk?.(h.fixtures.missing, before.id, target + 1))(),
            "NotFound",
          );
        },
      );

      gated(
        "openConsole yields a stream that greets with RFB and closes",
        "console",
        true,
        async () => {
          const handle = await h.hv.openConsole?.(h.fixtures.running);
          expect(handle).toBeDefined();
          if (!handle) return;
          try {
            const stream = await handle.connect();
            const first = await new Promise<string>((resolve, reject) => {
              const timer = setTimeout(() => reject(new Error("no greeting")), 5_000);
              stream.onMessage((data) => {
                clearTimeout(timer);
                resolve(decode(data));
              });
              stream.onClose(() => {
                clearTimeout(timer);
                reject(new Error("closed before the greeting"));
              });
            });
            expect(first.startsWith("RFB ")).toBe(true);
            const closed = new Promise<void>((resolve) => stream.onClose(() => resolve()));
            stream.close();
            await closed;
          } finally {
            await handle.close();
            await handle.close();
          }
        },
      );

      gated("openConsole on a missing VM throws NotFound", "console", true, async () => {
        await expectPortError((async () => h.hv.openConsole?.(h.fixtures.missing))(), "NotFound");
      });
    });

    describe("9. failures surface as typed errors", () => {
      it("getVm on a missing VM is null, but reads of it throw NotFound", async () => {
        expect(await h.hv.getVm(h.fixtures.missing)).toBeNull();
        await expectPortError(h.hv.listSnapshots(h.fixtures.missing), "NotFound");
        await expectPortError(h.hv.precheck(h.fixtures.missing, { kind: "vm.start" }), "NotFound");
      });

      write("actions on a missing VM throw NotFound", async () => {
        const { hv, fixtures } = h;
        await expectPortError(hv.start(fixtures.missing), "NotFound");
        await expectPortError(hv.shutdown(fixtures.missing, {}), "NotFound");
        await expectPortError(hv.reboot(fixtures.missing, {}), "NotFound");
        await expectPortError(
          hv.createSnapshot(fixtures.missing, {
            name: "abc",
            description: "",
            includeMemory: false,
          }),
          "NotFound",
        );
        await expectPortError(hv.rollback(fixtures.missing, { name: "abc" }), "NotFound");
        if (hv.capabilities().snapshots.delete) {
          await expectPortError(hv.deleteSnapshot(fixtures.missing, { name: "abc" }), "NotFound");
        }
      });

      it("an unknown task throws NotFound", async () => {
        await expectPortError(h.hv.taskStatus("UPID:does-not-exist"), "NotFound");
        await expectPortError(h.hv.taskLog("UPID:does-not-exist", { fromLine: 0 }), "NotFound");
      });

      write("actions on a locked VM throw Conflict", async () => {
        await expectPortError(h.hv.start(h.fixtures.locked), "Conflict");
      });

      write("a bad snapshot name throws Invalid", async () => {
        await expectPortError(
          h.hv.createSnapshot(h.fixtures.running, {
            name: "1bad",
            description: "",
            includeMemory: false,
          }),
          "Invalid",
        );
      });
    });
  });
};
