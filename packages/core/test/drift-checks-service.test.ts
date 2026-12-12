// Spec 073 T005: the drift-check service. One run stores one record with the stack join, the
// runner's check-mode diff at the last deployed revision, and the IaC workspaces; a source that
// fails never stops the run; the run fails only when every source failed; a stack with a deploy in
// progress is skipped; the ring keeps the latest 60 runs.
import type { DriftReport, IacWorkspaceFinding, StackDrift } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createDeployRunners } from "../src/app/deploy-runners.js";
import {
  cappedDiff,
  createDriftCheckService,
  DRIFT_CHECK_RETENTION,
  summaryOf,
} from "../src/app/drift-checks/index.js";
import { PortError } from "../src/ports/errors.js";
import type { IacRunnerPort } from "../src/ports/iac-runner.js";
import { createMiniStore } from "./support/mini-store.js";
import { createMemoryJournal, createStubDeployRunner } from "./support/stub-deploy.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const HOST = "docker-example-01";

const stack = (name: string, state: "in-sync" | "drifted" = "in-sync"): StackDrift => ({
  host: HOST,
  stack: name,
  declared: "in-sync",
  onHost: null,
  running: state,
  findings: [],
  units: [],
});

const reportOf = (stacks: StackDrift[], ok = true): DriftReport => ({
  stacks,
  sources: [
    {
      id: "repo",
      adapter: "fake",
      role: "declared",
      ok,
      error: ok ? null : "unreachable",
      readAt: NOW.toISOString(),
    },
  ],
  readAt: NOW.toISOString(),
});

const iacRunner = (
  findings: Record<string, IacWorkspaceFinding | "throw">,
): IacRunnerPort & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    describe: () => ({
      id: "iac",
      kind: "fake",
      workspaces: Object.keys(findings).map((id) => ({ id, adapter: "fake" })),
    }),
    async checkDrift(workspace) {
      calls.push(workspace);
      const f = findings[workspace];
      if (f === undefined || f === "throw") throw new PortError("Unreachable", "boom /srv/path");
      return f;
    },
  };
};

const inSync = (id: string): IacWorkspaceFinding => ({
  id,
  state: "in-sync",
  errorWord: null,
  resources: [],
  detailsUnavailable: false,
});

const drifted = (id: string): IacWorkspaceFinding => ({
  id,
  state: "drifted",
  errorWord: null,
  resources: [
    { addr: "example_vm.web", action: "update", attributes: ["memory"], sensitive: false },
  ],
  detailsUnavailable: false,
});

const setup = (
  stacks: StackDrift[] = [stack("shop", "drifted")],
  over: { ok?: boolean; iac?: IacRunnerPort[]; noRunner?: boolean } = {},
) => {
  const store = createMiniStore();
  const journal = createMemoryJournal();
  const runner = createStubDeployRunner("runner-1");
  const runners = over.noRunner
    ? createDeployRunners([])
    : createDeployRunners([{ runner, stacks: [`${HOST}/*`] }]);
  const drift = { report: async () => reportOf(stacks, over.ok ?? true) };
  const svc = createDriftCheckService({
    store,
    clock: () => NOW,
    drift,
    runners,
    journal,
    ...(over.iac ? { iac: over.iac } : {}),
  });
  const deployed = async (name: string, revision: string, outcome: "succeeded" | "running") => {
    const rec = await journal.begin({
      host: HOST,
      stack: name,
      revision,
      previousRevision: null,
      runnerId: "runner-1",
      kind: "deploy",
      planId: "plan-1",
      actor: "operator",
      startedAt: NOW.toISOString(),
    });
    if (outcome === "succeeded") {
      await journal.finish(rec.id, {
        outcome,
        finishedAt: NOW.toISOString(),
        eventCount: 0,
        lastEvents: [],
        message: "ok",
      });
    }
  };
  return { store, journal, runner, svc, deployed };
};

describe("drift-check service", () => {
  it("stores one record with the stack join, the config diff at the last deployed revision and the IaC findings", async () => {
    const iac = iacRunner({ network: inSync("network"), compute: drifted("compute") });
    const { svc, deployed, runner } = setup([stack("shop", "drifted")], { iac: [iac] });
    await deployed("shop", "r1", "succeeded");
    const calls: string[] = [];
    const orig = runner.preview.bind(runner);
    runner.preview = async (req, kind, d) => {
      calls.push(`${req.stack}@${req.revision}:${kind}`);
      return orig(req, kind, d);
    };
    const check = await svc.run({ scheduleRunId: "run-1" });

    expect(check.outcome).toBe("succeeded");
    expect(check.id).toBe("drift-check:1");
    expect(check.scheduleRunId).toBe("run-1");
    expect(check.stacks).toHaveLength(1);
    expect(check.stacks[0]?.key).toBe(`${HOST}/shop`);
    expect(check.stacks[0]?.config).toEqual({
      state: "drifted",
      reason: null,
      diff: "check diff text",
      revision: "r1",
    });
    expect(calls).toEqual([`shop@r1:check-diff`]);
    expect(check.workspaces.map((w) => [w.id, w.state])).toEqual([
      ["network", "in-sync"],
      ["compute", "drifted"],
    ]);
    expect(await svc.get("drift-check:1")).toEqual(check);
    expect(await svc.latest()).toEqual(check);
    const sum = summaryOf(check);
    expect(sum).toMatchObject({
      stacksChecked: 1,
      stacksDrifted: 1,
      configDrifted: 1,
      workspacesDrifted: 1,
      workspacesFailed: 0,
    });
  });

  it("lists a stack as not checked, never as drift, when it cannot be", async () => {
    const stacks = [stack("never"), stack("other")];
    const { svc, deployed, runner } = setup(stacks);
    await deployed("other", "r1", "succeeded");
    runner.previews = ["compose-diff"];
    const check = await svc.run();
    const never = check.stacks.find((s) => s.stack.stack === "never");
    const other = check.stacks.find((s) => s.stack.stack === "other");
    expect(never?.config.state).toBe("not-checked");
    expect(never?.config.reason).toMatch(/no check mode/);
    expect(other?.config.state).toBe("not-checked");

    runner.previews = ["compose-diff", "check-diff"];
    const again = await svc.run();
    const n = again.stacks.find((s) => s.stack.stack === "never");
    expect(n?.config.reason).toMatch(/never deployed/);
    expect(n?.config.diff).toBeNull();

    const none = setup([stack("shop")], { noRunner: true });
    const c = await none.svc.run();
    expect(c.stacks[0]?.config.reason).toMatch(/no deploy runner/);
  });

  it("reports an empty check diff as in sync and a failed one as failed", async () => {
    const { svc, deployed, runner } = setup();
    await deployed("shop", "r1", "succeeded");
    runner.previewText["check-diff"] = "  \n";
    expect((await svc.run()).stacks[0]?.config.state).toBe("in-sync");
    runner.previewText["check-diff"] = "x";
    runner.previewFails["check-diff"] = "check mode failed";
    const failed = (await svc.run()).stacks[0]?.config;
    expect(failed?.state).toBe("failed");
    expect(failed?.reason).toBe("check mode failed");
  });

  it("skips a stack with a deploy in progress", async () => {
    const { svc, deployed } = setup([stack("shop", "drifted")]);
    await deployed("shop", "r1", "succeeded");
    await deployed("shop", "r2", "running");
    const check = await svc.run();
    expect(check.stacks[0]?.skipped).toBe("deploying");
    expect(check.stacks[0]?.config.state).toBe("not-checked");
    expect(summaryOf(check).stacksChecked).toBe(0);
  });

  it("goes on when one workspace fails, naming only an error word", async () => {
    const iac = iacRunner({ a: "throw", b: drifted("b") });
    const { svc } = setup([stack("shop")], { iac: [iac] });
    const check = await svc.run();
    expect(check.outcome).toBe("succeeded");
    expect(check.workspaces[0]).toMatchObject({
      id: "a",
      state: "failed",
      errorWord: "unreachable",
    });
    expect(JSON.stringify(check)).not.toContain("/srv/path");
    expect(check.workspaces[1]?.state).toBe("drifted");
  });

  it("fails the run only when every source failed, and the earlier findings stay", async () => {
    const good = setup([stack("shop", "drifted")]);
    const first = await good.svc.run();
    expect(first.outcome).toBe("succeeded");

    const iac = iacRunner({ a: "throw" });
    const bad = createDriftCheckService({
      store: good.store,
      clock: () => new Date(NOW.getTime() + 1000),
      drift: { report: async () => reportOf([], false) },
      iac: [iac],
    });
    const failed = await bad.run();
    expect(failed.outcome).toBe("failed");
    expect(failed.error).toMatch(/every/);
    expect(failed.stacks).toEqual([]);
    expect((await bad.latest())?.id).toBe("drift-check:2");
    expect((await bad.latestSucceeded())?.id).toBe("drift-check:1");
  });

  it("fails the run when the drift report cannot be built and there is nothing else", async () => {
    const svc = createDriftCheckService({
      store: createMiniStore(),
      clock: () => NOW,
      drift: {
        report: async () => {
          throw new Error("no sources");
        },
      },
    });
    const c = await svc.run();
    expect(c.outcome).toBe("failed");
    expect(c.error).toBe("no sources");
  });

  it("hands the reconcile hook the stacks of the run and stores what it returns", async () => {
    const store = createMiniStore();
    const seen: unknown[] = [];
    const svc = createDriftCheckService({
      store,
      clock: () => NOW,
      drift: { report: async () => reportOf([stack("shop", "drifted"), stack("web")]) },
      reconcile: async (c) => {
        seen.push(c.map((x) => [x.key, x.drifted]));
        return [{ stack: `${HOST}/shop`, planId: "plan-9", reason: "proposed a plan" }];
      },
    });
    const check = await svc.run();
    expect(seen).toEqual([
      [
        [`${HOST}/shop`, true],
        [`${HOST}/web`, false],
      ],
    ]);
    expect(check.reconcile).toEqual([
      { stack: `${HOST}/shop`, planId: "plan-9", reason: "proposed a plan" },
    ]);
    expect(summaryOf(check).plansProposed).toBe(1);
  });

  it("keeps a ring of the latest runs and numbers them on", async () => {
    let t = NOW.getTime();
    const store = createMiniStore();
    const svc = createDriftCheckService({
      store,
      clock: () => {
        t += 1000;
        return new Date(t);
      },
      drift: { report: async () => reportOf([]) },
    });
    for (let i = 0; i < DRIFT_CHECK_RETENTION + 3; i++) await svc.run();
    const all = await svc.list();
    expect(all).toHaveLength(DRIFT_CHECK_RETENTION);
    expect(all[0]?.id).toBe(`drift-check:${DRIFT_CHECK_RETENTION + 3}`);
    expect(await svc.get("drift-check:1")).toBeNull();
    expect(await svc.get("drift-check:4")).not.toBeNull();
    expect(await svc.list(2)).toHaveLength(2);
  });

  it("redacts and caps a diff at 64 KiB", () => {
    const secretKey = ["DB", "PASSWORD"].join("_");
    const long = `${secretKey}: ${["plain", "value"].join("-")}\n${"x".repeat(70_000)}`;
    const out = cappedDiff(long);
    expect(out).toContain(`${secretKey}: ***`);
    expect(out).not.toContain("plain-value");
    expect(Buffer.byteLength(out)).toBeLessThan(65_536 + 64);
    expect(out.endsWith("[diff cut at 64 KiB]")).toBe(true);
  });
});
