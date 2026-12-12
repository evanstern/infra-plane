// Contract suite for BackupSourcePort (specs/030-backup-proof/contracts/backup-source-port.md).
// A case whose fixture the harness omits is skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BackupSourcePort, PortError, type SubjectKey } from "../../src/index.js";

/** One backup the harness planted at the source, and what the port must report for it. */
export interface BackupFixture {
  readonly id: string;
  readonly subject: SubjectKey;
  /** Null: the case does not check the size. */
  readonly sizeBytes?: number | null;
  /** Null: the case does not check the time. */
  readonly at?: Date;
}

export interface BackupSourceFixtures {
  /** Expected verification `verified`. */
  readonly verified?: BackupFixture;
  /** Expected verification `failed`. */
  readonly mismatch?: BackupFixture;
  /** Archive only. Expected verification `unverified`. */
  readonly noSidecar?: BackupFixture;
  /** Archive only. Expected outcome `in-progress`. */
  readonly inProgress?: BackupFixture;
  /** Only when `reportsFailedRuns`. Expected outcome `failed`. */
  readonly failedRun?: BackupFixture;
}

export interface BackupSourceHarness {
  readonly source: BackupSourcePort;
  readonly fixtures: BackupSourceFixtures;
  /** A source over the same kind of backing store that cannot be read. */
  unreachable?(): BackupSourcePort;
  /** A byte-level fingerprint of everything the source reads; equal before and after a listing. */
  snapshot?(): Promise<string>;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

export const backupSourceContract = (
  name: string,
  setup: () => Promise<BackupSourceHarness>,
): void => {
  describe(`BackupSourcePort contract: ${name}`, () => {
    let h: BackupSourceHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    const named = (): [string, BackupFixture][] =>
      Object.entries(h.fixtures).filter((e): e is [string, BackupFixture] => e[1] !== undefined);

    it("1. lists every fixture backup with its subject key, time and size", async (ctx) => {
      const fixtures = named();
      if (fixtures.length === 0) ctx.skip();
      const listed = await h.source.listBackups(future(5000));
      for (const [label, f] of fixtures) {
        const found = listed.find((b) => b.id === f.id);
        expect(found, `${label} is listed`).toBeDefined();
        expect(found?.subject).toBe(f.subject);
        expect(found?.at).toBeInstanceOf(Date);
        expect(Number.isNaN(found?.at.getTime())).toBe(false);
        if (f.at) expect(found?.at.getTime()).toBe(f.at.getTime());
        if (f.sizeBytes !== undefined) expect(found?.sizeBytes).toBe(f.sizeBytes);
      }
    });

    const expectState = async (
      ctx: { skip(): never },
      f: BackupFixture | undefined,
      check: (b: Awaited<ReturnType<BackupSourcePort["listBackups"]>>[number]) => void,
    ): Promise<void> => {
      if (!f) ctx.skip();
      const listed = await h.source.listBackups(future(5000));
      const found = listed.find((b) => b.id === f.id);
      expect(found).toBeDefined();
      if (found) check(found);
    };

    it("2a. maps a matching archive to verification verified", async (ctx) => {
      await expectState(ctx, h.fixtures.verified, (b) => {
        expect(b.verification.state).toBe("verified");
        expect(b.outcome).toBe("ok");
        expect(b.verification.checkedAt).toBeInstanceOf(Date);
      });
    });

    it("2b. maps a mismatching archive to verification failed", async (ctx) => {
      await expectState(ctx, h.fixtures.mismatch, (b) => {
        expect(b.verification.state).toBe("failed");
        expect(b.verification.reason).toBeTruthy();
      });
    });

    it("2c. maps an archive without a sidecar to verification unverified", async (ctx) => {
      await expectState(ctx, h.fixtures.noSidecar, (b) => {
        expect(b.verification.state).toBe("unverified");
      });
    });

    it("2d. maps a file still being written to outcome in-progress", async (ctx) => {
      await expectState(ctx, h.fixtures.inProgress, (b) => {
        expect(b.outcome).toBe("in-progress");
        expect(b.verification.state).not.toBe("verified");
      });
    });

    it("2e. reports a failed run as outcome failed, only when the source reports them", async (ctx) => {
      if (!h.source.capabilities().reportsFailedRuns) {
        const listed = await h.source.listBackups(future(5000));
        expect(listed.some((b) => b.outcome === "failed")).toBe(false);
        ctx.skip();
      }
      await expectState(ctx, h.fixtures.failedRun, (b) => {
        expect(b.outcome).toBe("failed");
      });
    });

    it("2f. returns unverified for every backup when the source cannot verify", async (ctx) => {
      if (h.source.capabilities().verification !== "none") ctx.skip();
      const listed = await h.source.listBackups(future(5000));
      for (const b of listed) expect(b.verification.state).toBe("unverified");
    });

    it("3. returns the same ids on two calls", async () => {
      const a = await h.source.listBackups(future(5000));
      const b = await h.source.listBackups(future(5000));
      expect(b.map((x) => x.id).sort()).toEqual(a.map((x) => x.id).sort());
    });

    it("4. throws Unreachable when the source cannot be read, within the deadline", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      const dead = make();
      const started = Date.now();
      const err = await dead.listBackups(future(2000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Unreachable");
      expect(Date.now() - started).toBeLessThan(2500);
    });

    it("6. reports well-formed jobs when the source has the jobs capability", async (ctx) => {
      if (h.source.capabilities().jobs !== true) ctx.skip();
      const report = await h.source.listJobs?.(future(5000));
      expect(report).toBeDefined();
      if (!report) return;
      const ids = report.jobs.map((j) => j.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const j of report.jobs) {
        expect(j.id.length).toBeGreaterThan(0);
        expect(typeof j.enabled).toBe("boolean");
        expect(["all", "list", "pool", "other"]).toContain(j.selection);
        for (const k of j.subjects) expect(k).toMatch(/^vm:[1-9][0-9]*$/);
      }
      for (const k of report.uncovered) expect(k).toMatch(/^vm:[1-9][0-9]*$/);
    });

    it("7. a source without the jobs capability has no listJobs, or it throws Invalid", async () => {
      if (h.source.capabilities().jobs === true || h.source.listJobs === undefined) return;
      const err = await h.source.listJobs(future(5000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Invalid");
    });

    it("5. leaves the source byte-for-byte unchanged", async (ctx) => {
      const snapshot = h.snapshot;
      if (!snapshot) return ctx.skip();
      const before = await snapshot();
      await h.source.listBackups(future(5000));
      await h.source.listBackups(future(5000));
      expect(await snapshot()).toBe(before);
    });
  });
};
