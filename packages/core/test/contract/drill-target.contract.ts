// Contract suite for DrillTargetPort (ADR-0040, spec 049). A case whose harness hook is omitted
// is skipped.
import { afterAll, describe, expect, it } from "vitest";
import {
  type DrillBackup,
  type DrillCheck,
  type DrillTarget,
  type DrillTargetPort,
  isPortError,
} from "../../src/index.js";

export interface DrillTargetHarness {
  readonly port: DrillTargetPort;
  /** A backup whose drill passes every check below. */
  readonly backup: DrillBackup;
  /** Optional file check that passes on `backup`. */
  readonly passingFile?: { readonly path: string; readonly sha256?: string };
  /** Optional in-guest checks that pass on `backup`; run when the adapter reports `exec`. */
  readonly passingExec?: readonly DrillCheck[];
  /** An in-guest check that fails on `backup` (a program that exits non-zero), with retrySec 0. */
  readonly failingExec?: DrillCheck;
  /** A target outside the pool: every operation must refuse it. */
  readonly outside: DrillTarget;
  /** A target inside the pool that does not carry the marker: teardown must refuse it. */
  readonly unmarked?: DrillTarget;
  /**
   * Spec 082: checks that run and pass between prepare and teardown, in place of boot and agent
   * (an archive target has no boot). Default boot and agent.
   */
  readonly baseChecks?: readonly DrillCheck[];
  /** False for a pool that has no fixed size (a folder per drill). Default true. */
  readonly boundedPool?: boolean;
  cleanup(): Promise<void>;
}

const later = (): Date => new Date(Date.now() + 30_000);

export const drillTargetContract = (
  name: string,
  build: () => Promise<DrillTargetHarness>,
): void => {
  describe(`DrillTargetPort contract: ${name}`, () => {
    let h: DrillTargetHarness | undefined;
    const harness = async (): Promise<DrillTargetHarness> => {
      h ??= await build();
      return h;
    };
    afterAll(async () => {
      await h?.cleanup();
    });

    const refused = async (p: Promise<unknown>): Promise<void> => {
      const err = await p.then(
        () => null,
        (e: unknown) => e,
      );
      expect(isPortError(err, "Forbidden")).toBe(true);
    };

    it("names the source kinds and check kinds it supports", async () => {
      const { port, backup } = await harness();
      const caps = port.capabilities();
      expect(caps.sources).toContain(backup.kind);
      expect(caps.checks).toEqual(
        expect.arrayContaining(
          (h?.baseChecks ?? [{ kind: "boot" }, { kind: "agent" }]).map((c) => c.kind),
        ),
      );
    });

    it("runs a drill: prepare, start, probe, list as a leftover, teardown", async () => {
      const { port, backup, passingFile } = await harness();
      const target = await port.prepare(backup, { planId: "plan-contract" });
      expect(target.id).not.toBe("");
      expect(target.label).not.toBe("");
      expect((await port.listLeftovers()).map((t) => t.id)).toContain(target.id);
      await port.start(target);
      const checks = [
        ...(h?.baseChecks ?? [{ kind: "boot" }, { kind: "agent" }]),
        ...(passingFile ? [{ kind: "file" as const, ...passingFile }] : []),
      ] as const;
      const results = await port.probe(target, checks, later());
      expect(results.map((r) => r.check)).toEqual(checks);
      expect(results.map((r) => r.status)).toEqual(checks.map(() => "passed"));
      await port.teardown(target);
      expect((await port.listLeftovers()).map((t) => t.id)).not.toContain(target.id);
    });

    it("declares whether it can exec, and runs in-guest checks when it can (spec 067)", async () => {
      const { port, backup, passingExec, failingExec } = await harness();
      const caps = port.capabilities();
      expect(typeof caps.exec).toBe("boolean");
      if (!caps.exec) return;
      expect(caps.checks).toEqual(expect.arrayContaining(["command"]));
      const target = await port.prepare(backup, { planId: "plan-contract-exec" });
      try {
        await port.start(target);
        const base = h?.baseChecks ?? [{ kind: "boot" }, { kind: "agent" }];
        const checks: DrillCheck[] = [
          ...base,
          ...(passingExec ?? []),
          ...(failingExec ? [failingExec] : []),
        ];
        const results = await port.probe(target, checks, later(), {});
        expect(results.map((r) => r.check)).toEqual(checks);
        expect(results.map((r) => r.status)).toEqual([
          ...base.map(() => "passed"),
          ...(passingExec ?? []).map(() => "passed"),
          ...(failingExec ? ["failed"] : []),
        ]);
        // A result never carries more than 1 KB of evidence.
        for (const r of results) expect((r.evidence ?? "").length).toBeLessThanOrEqual(1024);
      } finally {
        await port.teardown(target);
      }
    });

    it("reports a free id while the pool has room, and none once it is full", async () => {
      const { port, backup, boundedPool } = await harness();
      expect(await port.hasFreeId()).toBe(true);
      if (boundedPool === false) return;
      const made: DrillTarget[] = [];
      try {
        // Fill the pool: prepare until the port reports a Conflict (no free id).
        for (let i = 0; i < 64; i++) {
          if (!(await port.hasFreeId())) break;
          made.push(await port.prepare(backup, { planId: "plan-contract-full" }));
        }
        expect(await port.hasFreeId()).toBe(false);
        const err = await port.prepare(backup, { planId: "plan-contract-over" }).then(
          () => null,
          (e: unknown) => e,
        );
        expect(isPortError(err, "Conflict")).toBe(true);
      } finally {
        for (const t of made) await port.teardown(t).catch(() => undefined);
      }
      expect(await port.hasFreeId()).toBe(true);
    });

    it("refuses every operation on a target outside the pool", async () => {
      const { port, outside } = await harness();
      await refused(port.start(outside));
      await refused(port.probe(outside, [{ kind: "boot" }], later()));
      await refused(port.teardown(outside));
    });

    it("refuses to tear down a target without the marker", async () => {
      const { port, unmarked } = await harness();
      if (!unmarked) return;
      await refused(port.teardown(unmarked));
    });
  });
};
