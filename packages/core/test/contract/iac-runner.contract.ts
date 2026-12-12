// Contract suite for IacRunnerPort (spec 073, ADR-0061). Every adapter passes it: it describes
// itself and its workspaces, reports an in-sync workspace and a drifted one (resource addresses,
// actions and attribute names, never a value), ends a check that cannot finish as a failed result
// with an error word, refuses a workspace it does not serve, honours a deadline already past, and
// lets no string the harness names as a secret reach a finding. The port has no apply method, and
// the suite asserts it.
import {
  IAC_ERROR_WORDS,
  type IacWorkspaceFinding,
  iacWorkspaceFindingSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type IacRunnerPort, PortError, type PortErrorCode } from "../../src/index.js";

export interface IacRunnerHarness {
  readonly runner: IacRunnerPort;
  readonly expected: {
    readonly id: string;
    readonly kind: string;
    /** Workspace ids the runner serves. */
    readonly workspaces: readonly string[];
  };
  /** A workspace whose real state matches. */
  readonly inSync: string;
  /** A workspace that drifted, with the resource addresses its check must name. */
  readonly drifted: { readonly workspace: string; readonly addrs: readonly string[] };
  /** A runner and workspace whose check runs and fails, with the word it must report. */
  failing?(): {
    readonly runner: IacRunnerPort;
    readonly workspace: string;
    readonly errorWord: IacWorkspaceFinding["errorWord"];
  };
  /** Strings the runner holds as secrets or attribute values: they must never appear in output. */
  readonly neverContains?: readonly string[];
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const iacRunnerContract = (name: string, setup: () => Promise<IacRunnerHarness>): void => {
  describe(`IacRunnerPort contract: ${name}`, () => {
    let h: IacRunnerHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("describes itself with an id, a kind and the workspaces it serves", () => {
      const d = h.runner.describe();
      expect(d.id).toBe(h.expected.id);
      expect(d.kind).toBe(h.expected.kind);
      expect(d.workspaces.map((w) => w.id).sort()).toEqual([...h.expected.workspaces].sort());
      expect(new Set(d.workspaces.map((w) => w.id)).size).toBe(d.workspaces.length);
    });

    it("has no way to apply", () => {
      const names = Object.getOwnPropertyNames(h.runner).concat(
        Object.getOwnPropertyNames(Object.getPrototypeOf(h.runner) ?? {}),
      );
      expect(names.filter((n) => /apply|destroy|deploy/i.test(n))).toEqual([]);
    });

    it("reports an in-sync workspace with no resources", async () => {
      const f = await h.runner.checkDrift(h.inSync, future(30_000));
      iacWorkspaceFindingSchema.parse(f);
      expect(f.id).toBe(h.inSync);
      expect(f.state).toBe("in-sync");
      expect(f.errorWord).toBeNull();
      expect(f.resources).toEqual([]);
    });

    it("reports a drifted workspace by resource address, action and attribute names", async () => {
      const f = await h.runner.checkDrift(h.drifted.workspace, future(30_000));
      iacWorkspaceFindingSchema.parse(f);
      expect(f.id).toBe(h.drifted.workspace);
      expect(f.state).toBe("drifted");
      expect(f.errorWord).toBeNull();
      expect(f.resources.map((r) => r.addr).sort()).toEqual([...h.drifted.addrs].sort());
      for (const r of f.resources) {
        expect(r.action.length).toBeGreaterThan(0);
        expect(r.attributes.every((a) => typeof a === "string")).toBe(true);
      }
    });

    it("ends a check that runs and fails as a failed result with an error word", async () => {
      if (!h.failing) return;
      const f = h.failing();
      const out = await f.runner.checkDrift(f.workspace, future(30_000));
      iacWorkspaceFindingSchema.parse(out);
      expect(out.state).toBe("failed");
      expect(out.errorWord).toBe(f.errorWord);
      expect(IAC_ERROR_WORDS).toContain(out.errorWord);
      expect(out.resources).toEqual([]);
    });

    it("throws NotFound for a workspace it does not serve", async () => {
      await expectPortError(h.runner.checkDrift("no-such-workspace", future(30_000)), "NotFound");
    });

    it("throws Unreachable when the deadline has already passed", async () => {
      await expectPortError(
        h.runner.checkDrift(h.inSync, new Date(Date.now() - 1000)),
        "Unreachable",
      );
    });

    it("lets no secret or attribute value reach a finding", async () => {
      const bad = h.neverContains ?? [];
      if (bad.length === 0) return;
      const out: unknown[] = [
        h.runner.describe(),
        await h.runner.checkDrift(h.inSync, future(30_000)),
        await h.runner.checkDrift(h.drifted.workspace, future(30_000)),
      ];
      if (h.failing) {
        const f = h.failing();
        out.push(await f.runner.checkDrift(f.workspace, future(30_000)));
      }
      const text = JSON.stringify(out);
      for (const s of bad) {
        if (s.length > 0) expect(text.includes(s)).toBe(false);
      }
    });
  });
};
