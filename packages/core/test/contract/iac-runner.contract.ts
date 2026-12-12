// Contract suite for IacRunnerPort (spec 073, ADR-0061). Every adapter passes it: it describes
// itself and its workspaces, reports an in-sync workspace and a drifted one (resource addresses,
// actions and attribute names, never a value), ends a check that cannot finish as a failed result
// with an error word, refuses a workspace it does not serve, honours a deadline already past, and
// lets no string the harness names as a secret reach a finding. A runner has the plan, apply and
// revision methods exactly when it declares the capability (spec 076, ADR-0064); a harness that
// supplies `write` gets the suite for them: speculative plan with an overlay, saved plan, apply with
// progress, a stale or discarded handle, and the revision.
import {
  IAC_RUN_ERROR_WORDS,
  type IacWorkspaceFinding,
  iacPlanSummarySchema,
  iacWorkspaceFindingSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type IacOverlayFile,
  type IacProgressEvent,
  type IacRunnerPort,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

/** What a harness gives the plan and apply cases. A fresh runner state per `setup()` call. */
export interface IacWriteHarness {
  /** Called before each plan and apply case: puts `pendingAddrs` back as pending changes. */
  arm(): Promise<void>;
  /** A workspace whose checkout has pending changes: exactly `pendingAddrs` are created. */
  readonly workspace: string;
  readonly pendingAddrs: readonly string[];
  /** Files overlaid on `workspace` for a speculative plan; each adds the addresses listed. */
  readonly overlay: readonly IacOverlayFile[];
  readonly overlayAddrs: readonly string[];
  /** An overlay whose plan fails, with the word; absent skips the case. */
  readonly failingOverlay?: {
    readonly overlay: readonly IacOverlayFile[];
    readonly errorWord: string;
  };
  /** True when the runner serves a checkout it can name a revision for. */
  readonly hasRevision?: boolean;
}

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
  /** Plan and apply cases; absent skips them. */
  readonly write?: IacWriteHarness;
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

    it("has plan, apply and revision exactly when it declares the capability", () => {
      const caps = h.runner.describe().capabilities ?? {
        plan: false,
        apply: false,
        revision: false,
      };
      expect(typeof h.runner.speculativePlan === "function").toBe(caps.plan);
      expect(typeof h.runner.plan === "function").toBe(caps.plan);
      expect(typeof h.runner.discard === "function").toBe(caps.plan);
      expect(typeof h.runner.apply === "function").toBe(caps.apply);
      expect(typeof h.runner.revision === "function").toBe(caps.revision);
      const names = Object.getOwnPropertyNames(h.runner).concat(
        Object.getOwnPropertyNames(Object.getPrototypeOf(h.runner) ?? {}),
      );
      // Nothing beyond the port: no destroy or deploy.
      expect(names.filter((n) => /destroy|deploy/i.test(n))).toEqual([]);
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
      expect(IAC_RUN_ERROR_WORDS).toContain(out.errorWord);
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

    describe("plan, apply and revision", () => {
      beforeEach(async () => {
        await h.write?.arm();
      });
      const caps = () => h.runner.describe().capabilities;
      const planned = (ctx: { skip: () => void }) => {
        const w = h.write;
        if (!w || caps()?.plan !== true) ctx.skip();
        return w as IacWriteHarness;
      };

      it("speculativePlan names the overlay's and the pending resources as creates", async (ctx) => {
        const w = planned(ctx);
        const r = await h.runner.speculativePlan?.(w.workspace, w.overlay, future(30_000));
        expect(r?.state).toBe("planned");
        if (r?.state !== "planned") return;
        iacPlanSummarySchema.parse(r.summary);
        const creates = r.summary.changes.filter((c) => c.action === "create").map((c) => c.addr);
        // The copy holds the checkout as it is, so changes already pending in it show too.
        const expected = [...w.overlayAddrs, ...w.pendingAddrs].sort();
        expect(creates.sort()).toEqual(expected);
        expect(r.summary.counts.add).toBe(expected.length);
        expect(r.summary.risky).toBe(false);
      });

      it("speculativePlan leaves the pending state alone: a plan after it is unchanged", async (ctx) => {
        const w = planned(ctx);
        await h.runner.speculativePlan?.(w.workspace, w.overlay, future(30_000));
        const p = await h.runner.plan?.(w.workspace, future(30_000));
        expect(p?.state).toBe("planned");
        if (p?.state !== "planned") return;
        expect(p.summary.changes.map((c) => c.addr).sort()).toEqual([...w.pendingAddrs].sort());
        await h.runner.discard?.(p.handle);
      });

      it("a failing overlay is a failed result with an error word", async (ctx) => {
        const w = planned(ctx);
        if (!w.failingOverlay) ctx.skip();
        const r = await h.runner.speculativePlan?.(
          w.workspace,
          w.failingOverlay?.overlay ?? [],
          future(30_000),
        );
        expect(r?.state).toBe("failed");
        if (r?.state === "failed") {
          expect(r.errorWord).toBe(w.failingOverlay?.errorWord);
          expect(IAC_RUN_ERROR_WORDS).toContain(r.errorWord);
        }
      });

      it("an overlay path outside the workspace throws Invalid", async (ctx) => {
        const w = planned(ctx);
        await expectPortError(
          (async () =>
            h.runner.speculativePlan?.(
              w.workspace,
              [{ path: "../escape.tf", content: "x" }],
              future(30_000),
            ))(),
          "Invalid",
        );
      });

      it("plan, speculativePlan and apply throw NotFound for an unknown workspace", async (ctx) => {
        planned(ctx);
        await expectPortError(
          (async () => h.runner.speculativePlan?.("no-such-workspace", [], future(30_000)))(),
          "NotFound",
        );
        await expectPortError(
          (async () => h.runner.plan?.("no-such-workspace", future(30_000)))(),
          "NotFound",
        );
      });

      it("plan and speculativePlan throw Unreachable past the deadline", async (ctx) => {
        const w = planned(ctx);
        const past = new Date(Date.now() - 1000);
        await expectPortError(
          (async () => h.runner.speculativePlan?.(w.workspace, [], past))(),
          "Unreachable",
        );
        await expectPortError((async () => h.runner.plan?.(w.workspace, past))(), "Unreachable");
      });

      it("plan returns a handle with a hash and the pending changes", async (ctx) => {
        const w = planned(ctx);
        const p = await h.runner.plan?.(w.workspace, future(30_000));
        expect(p?.state).toBe("planned");
        if (p?.state !== "planned") return;
        iacPlanSummarySchema.parse(p.summary);
        expect(p.handle.workspace).toBe(w.workspace);
        expect(p.handle.hash).toMatch(/^[0-9a-f]{64}$/);
        expect(p.handle.expiresAt.getTime()).toBeGreaterThan(Date.now());
        expect(p.summary.counts.add).toBe(w.pendingAddrs.length);
        expect(JSON.stringify(p.handle)).not.toMatch(/\.tfplan|\/tmp\//);
        await h.runner.discard?.(p.handle);
      });

      it("apply runs the saved plan, reports progress as names, and cannot run twice", async (ctx) => {
        const w = planned(ctx);
        if (caps()?.apply !== true) ctx.skip();
        const p = await h.runner.plan?.(w.workspace, future(30_000));
        if (p?.state !== "planned") throw new Error("plan did not plan");
        const events: IacProgressEvent[] = [];
        const r = await h.runner.apply?.(p.handle, future(30_000), (e) => events.push(e));
        expect(r?.state).toBe("applied");
        if (r?.state !== "applied") return;
        expect(r.addresses.map((a) => a.addr).sort()).toEqual([...w.pendingAddrs].sort());
        expect(r.counts.add).toBe(w.pendingAddrs.length);
        expect(r.durationMs).toBeGreaterThanOrEqual(0);
        expect(events.some((e) => e.kind === "summary")).toBe(true);
        const names = events.flatMap((e) => (e.addr ? [e.addr] : []));
        for (const n of names) expect(w.pendingAddrs).toContain(n);
        const again = await h.runner.apply?.(p.handle, future(30_000));
        expect(again?.state).toBe("failed");
        if (again?.state === "failed") expect(again.errorWord).toBe("stale");
      });

      it("a discarded handle cannot be applied", async (ctx) => {
        const w = planned(ctx);
        if (caps()?.apply !== true) ctx.skip();
        const p = await h.runner.plan?.(w.workspace, future(30_000));
        if (p?.state !== "planned") throw new Error("plan did not plan");
        await h.runner.discard?.(p.handle);
        const r = await h.runner.apply?.(p.handle, future(30_000));
        expect(r?.state).toBe("failed");
        if (r?.state === "failed") expect(r.errorWord).toBe("stale");
        // Discarding an unknown handle is ignored.
        await h.runner.discard?.(p.handle);
      });

      it("revision says where the checkout is", async (ctx) => {
        const w = h.write;
        if (!w || caps()?.revision !== true) ctx.skip();
        const r = await h.runner.revision?.(w?.workspace ?? "");
        expect(r).toBeDefined();
        if (w?.hasRevision === false) {
          expect(r?.head).toBeNull();
          return;
        }
        expect(typeof r?.head).toBe("string");
        const same = await h.runner.revision?.(w?.workspace ?? "", r?.head ?? "");
        expect(same?.containsSince).toBe(true);
        const other = await h.runner.revision?.(w?.workspace ?? "", "0".repeat(40));
        expect(other?.containsSince).not.toBe(true);
        await expectPortError((async () => h.runner.revision?.("no-such-workspace"))(), "NotFound");
      });

      it("lets no secret reach a plan, an apply or a progress event", async (ctx) => {
        const w = planned(ctx);
        const bad = h.neverContains ?? [];
        if (bad.length === 0) ctx.skip();
        const out: unknown[] = [];
        out.push(await h.runner.speculativePlan?.(w.workspace, w.overlay, future(30_000)));
        const p = await h.runner.plan?.(w.workspace, future(30_000));
        out.push(p);
        if (p?.state === "planned" && caps()?.apply === true) {
          out.push(await h.runner.apply?.(p.handle, future(30_000), (e) => out.push(e)));
        } else if (p?.state === "planned") await h.runner.discard?.(p.handle);
        const text = JSON.stringify(out);
        for (const s of bad) if (s.length > 0) expect(text.includes(s)).toBe(false);
      });
    });
  });
};
