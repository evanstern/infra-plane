// Contract suite for WorkloadRuntimePort (ADR-0026, spec 044). A fresh harness is set up per case,
// because restart and stop change the runtime. A case whose fixture the harness omits is skipped.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PortError,
  type PortErrorCode,
  UNGROUPED_STACK,
  type WorkloadRuntimePort,
} from "../../src/index.js";

export interface RuntimeContractFixtures {
  /** A running workload in a named stack. Restart and stop act on it. */
  readonly running: { readonly id: string; readonly stack: string };
  /** A workload whose definition the adapter names (spec 056); its `unit` must equal `unit`. */
  readonly unit?: { readonly id: string; readonly unit: string };
  /** A workload with no stack label; the runtime reports it in the `ungrouped` stack. */
  readonly ungrouped?: { readonly id: string };
  /** An id the runtime does not know. */
  readonly missingId: string;
  /**
   * A workload whose log cap the runtime reports (spec 045). `expected` is the whole `logCap`
   * (`{ maxBytes: null }` for logs with no limit; null when the runtime does not say).
   */
  readonly logCap?: { readonly id: string; readonly expected: { maxBytes: number | null } | null };
  /** Present when the adapter supports logs. `texts` are all the lines in order, oldest first. */
  readonly logs?: {
    readonly id: string;
    readonly texts: readonly string[];
    /** Lines at or after `since`, in order. */
    readonly since?: { readonly at: Date; readonly texts: readonly string[] };
  };
}

export interface RuntimeContractHarness {
  readonly runtime: WorkloadRuntimePort;
  readonly fixtures: RuntimeContractFixtures;
  /** A runtime of the same kind whose host cannot be reached. */
  unreachable?(): WorkloadRuntimePort;
  /** Makes the runtime produce one more log line for `id`, for follow cases. */
  emitLine?(id: string, text: string): Promise<void>;
  cleanup(): Promise<void>;
}

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

const within = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${what} did not finish within ${ms} ms`)), ms),
    ),
  ]);

export const runtimeContract = (
  name: string,
  setup: () => Promise<RuntimeContractHarness>,
  opts: { readOnly?: boolean } = {},
): void => {
  const write = opts.readOnly ? it.skip : it;

  describe(`WorkloadRuntimePort contract: ${name}`, () => {
    let h: RuntimeContractHarness;
    beforeEach(async () => {
      h = await setup();
    });
    afterEach(async () => {
      await h.cleanup();
    });

    it("1. names the host and the kind, and answers a ping", async () => {
      expect(h.runtime.name.length).toBeGreaterThan(0);
      expect(h.runtime.kind.length).toBeGreaterThan(0);
      expect(await h.runtime.ping()).toBe(true);
    });

    it("2. lists workloads of this host with their stack, state and read time", async () => {
      const listed = await h.runtime.listWorkloads();
      const w = listed.find((x) => x.id === h.fixtures.running.id);
      expect(w, "the running fixture is listed").toBeDefined();
      expect(w?.host).toBe(h.runtime.name);
      expect(w?.stack).toBe(h.fixtures.running.stack);
      expect(w?.state).toBe("running");
      expect(w?.name.length).toBeGreaterThan(0);
      expect(w?.observedAt).toBeInstanceOf(Date);
      for (const x of listed) {
        expect(x.host).toBe(h.runtime.name);
        expect(x.stack.length).toBeGreaterThan(0);
      }
    });

    it("3. puts a workload without a stack label in the ungrouped stack", async (ctx) => {
      const u = h.fixtures.ungrouped;
      if (!u) return ctx.skip();
      const w = (await h.runtime.listWorkloads()).find((x) => x.id === u.id);
      expect(w?.stack).toBe(UNGROUPED_STACK);
    });

    it("3b. names the definition of a workload the adapter can match to a declaration", async (ctx) => {
      const u = h.fixtures.unit;
      if (!u) return ctx.skip();
      const w = (await h.runtime.listWorkloads()).find((x) => x.id === u.id);
      expect(w?.unit).toBe(u.unit);
      expect((await h.runtime.getWorkload(u.id))?.unit).toBe(u.unit);
    });

    it("4. gets one workload, and null for an unknown id", async () => {
      const w = await h.runtime.getWorkload(h.fixtures.running.id);
      expect(w?.id).toBe(h.fixtures.running.id);
      expect(w?.host).toBe(h.runtime.name);
      expect(await h.runtime.getWorkload(h.fixtures.missingId)).toBeNull();
    });

    it("5. reports health only when it declares the capability", async () => {
      if (h.runtime.capabilities().health) return;
      for (const w of await h.runtime.listWorkloads()) expect(w.health).toBeNull();
    });

    it("6. lists volumes and networks when declared, and throws Unsupported when not", async () => {
      const caps = h.runtime.capabilities();
      if (caps.volumes) {
        for (const v of await h.runtime.listVolumes()) {
          expect(v.host).toBe(h.runtime.name);
          expect(v.name.length).toBeGreaterThan(0);
        }
      } else {
        await expectPortError(h.runtime.listVolumes(), "Unsupported");
      }
      if (caps.networks) {
        for (const n of await h.runtime.listNetworks()) {
          expect(n.host).toBe(h.runtime.name);
          expect(n.name.length).toBeGreaterThan(0);
        }
      } else {
        await expectPortError(h.runtime.listNetworks(), "Unsupported");
      }
    });

    it("7. throws Unsupported for logs, follow, restart and stop it does not declare", async () => {
      const caps = h.runtime.capabilities();
      const id = h.fixtures.running.id;
      if (!caps.logs) await expectPortError(h.runtime.logs(id, { tail: 10 }), "Unsupported");
      if (!caps.logsFollow) {
        const ac = new AbortController();
        const drain = async () => {
          for await (const _ of h.runtime.followLogs(id, { signal: ac.signal })) break;
        };
        await expectPortError(drain(), "Unsupported");
      }
      if (!caps.restart) await expectPortError(h.runtime.restart(id), "Unsupported");
      if (!caps.stop) await expectPortError(h.runtime.stop(id), "Unsupported");
    });

    it("8. returns the last lines in order for a tail", async (ctx) => {
      const l = h.fixtures.logs;
      if (!l || !h.runtime.capabilities().logs) return ctx.skip();
      const all = await h.runtime.logs(l.id, { tail: l.texts.length + 100 });
      expect(all.map((x) => x.text)).toEqual(l.texts);
      for (const line of all) expect(line.workloadId).toBe(l.id);
      const last2 = await h.runtime.logs(l.id, { tail: 2 });
      expect(last2.map((x) => x.text)).toEqual(l.texts.slice(-2));
    });

    it("9. returns only lines at or after since", async (ctx) => {
      const l = h.fixtures.logs;
      if (!l?.since || !h.runtime.capabilities().logs) return ctx.skip();
      const lines = await h.runtime.logs(l.id, { tail: 1000, since: l.since.at });
      expect(lines.map((x) => x.text)).toEqual(l.since.texts);
      for (const line of lines) {
        if (line.at) expect(line.at.getTime()).toBeGreaterThanOrEqual(l.since.at.getTime());
      }
    });

    it("10. ends a follow when the signal aborts", async (ctx) => {
      const l = h.fixtures.logs;
      if (!l || !h.runtime.capabilities().logsFollow) return ctx.skip();
      const ac = new AbortController();
      const done = (async () => {
        const seen: string[] = [];
        for await (const line of h.runtime.followLogs(l.id, { signal: ac.signal })) {
          seen.push(line.text);
        }
        return seen;
      })();
      setTimeout(() => ac.abort(), 50);
      await within(done, 3000, "the follow");
    });

    it("11. delivers lines emitted while following", async (ctx) => {
      const l = h.fixtures.logs;
      if (!l || !h.runtime.capabilities().logsFollow || !h.emitLine) return ctx.skip();
      const emit = h.emitLine;
      const ac = new AbortController();
      const got = (async () => {
        for await (const line of h.runtime.followLogs(l.id, {
          since: new Date(Date.now() - 1),
          signal: ac.signal,
        })) {
          if (line.text === "contract-follow-line") {
            ac.abort();
            return line;
          }
        }
        return null;
      })();
      await new Promise((r) => setTimeout(r, 50));
      await emit(l.id, "contract-follow-line");
      const line = await within(got, 3000, "the emitted line");
      expect(line?.workloadId).toBe(l.id);
    });

    write(
      "12. restart leaves the workload running with a newer start or a higher count",
      async (ctx) => {
        if (!h.runtime.capabilities().restart) return ctx.skip();
        const id = h.fixtures.running.id;
        const before = await h.runtime.getWorkload(id);
        await new Promise((r) => setTimeout(r, 5));
        await h.runtime.restart(id, { timeoutSec: 1 });
        const after = await h.runtime.getWorkload(id);
        expect(after?.state).toBe("running");
        const startedLater =
          before?.startedAt && after?.startedAt
            ? after.startedAt.getTime() > before.startedAt.getTime()
            : false;
        const countedUp =
          before?.restartCount != null && after?.restartCount != null
            ? after.restartCount > before.restartCount
            : false;
        expect(startedLater || countedUp).toBe(true);
      },
    );

    write("13. stop leaves the workload not running", async (ctx) => {
      if (!h.runtime.capabilities().stop) return ctx.skip();
      const id = h.fixtures.running.id;
      await h.runtime.stop(id, { timeoutSec: 1 });
      const after = await h.runtime.getWorkload(id);
      expect(after).not.toBeNull();
      expect(after?.state).not.toBe("running");
    });

    it("14. throws NotFound for an unknown id on logs, restart and stop", async () => {
      const caps = h.runtime.capabilities();
      const id = h.fixtures.missingId;
      if (caps.logs) await expectPortError(h.runtime.logs(id, { tail: 5 }), "NotFound");
      if (caps.restart && !opts.readOnly) await expectPortError(h.runtime.restart(id), "NotFound");
      if (caps.stop && !opts.readOnly) await expectPortError(h.runtime.stop(id), "NotFound");
    });

    it("15. maps an unreachable host to Unreachable and a false ping", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      const dead = make();
      expect(await dead.ping()).toBe(false);
      await expectPortError(dead.listWorkloads(), "Unreachable");
      await expectPortError(dead.getWorkload(h.fixtures.running.id), "Unreachable");
    });

    it("16. returns the same ids on two listings", async () => {
      const a = await h.runtime.listWorkloads();
      const b = await h.runtime.listWorkloads();
      expect(b.map((x) => x.id).sort()).toEqual(a.map((x) => x.id).sort());
    });

    it("17. reports a log cap as a byte limit, no limit, or not at all", async () => {
      for (const w of await h.runtime.listWorkloads()) {
        if (w.logCap === undefined || w.logCap === null) continue;
        if (w.logCap.maxBytes !== null) {
          expect(Number.isInteger(w.logCap.maxBytes)).toBe(true);
          expect(w.logCap.maxBytes).toBeGreaterThan(0);
        }
      }
    });

    it("18. reports the log cap of the logCap fixture on a list and on a get", async (ctx) => {
      const f = h.fixtures.logCap;
      if (!f) return ctx.skip();
      const listed = (await h.runtime.listWorkloads()).find((x) => x.id === f.id);
      expect(listed?.logCap ?? null).toEqual(f.expected);
      const got = await h.runtime.getWorkload(f.id);
      expect(got?.logCap ?? null).toEqual(f.expected);
    });
  });
};
