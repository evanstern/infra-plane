// T006: the stack action family (spec 058): plan target, previews, fingerprint and drift, apply
// with streamed events into the task log, deploy records, rollback, redaction.
import { describe, expect, it } from "vitest";
import { createDeployRunners } from "../src/app/deploy-runners.js";
import type { Gate } from "../src/app/gate.js";
import { isGateError, isStackTarget, type PlanRecord } from "../src/domain/plan.js";
import type { TaskLogRecord } from "../src/domain/task-log.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createMemoryJournal, createStubDeployRunner } from "./support/stub-deploy.js";
import { createStubDesired, declared } from "./support/stub-desired.js";
import { createStubRuntime, workload } from "./support/stub-runtime.js";

const H = "docker-example-01";
const S = "shop";
const compose = (tag: string, extra = "") =>
  `services:\n  web:\n    image: registry.example.internal/shop/web:${tag}\n${extra}`;

const setup = (over: { history?: boolean; noRunner?: boolean; noFiles?: boolean } = {}) => {
  const runner = createStubDeployRunner();
  const desired = createStubDesired("repo", [declared("repo", H, S, [["web", "x"]])]);
  if (!over.noFiles) {
    desired.revisions[`${H}/${S}`] = [
      { revision: "rev1", files: [{ path: "shop/compose.yaml", content: compose("1") }] },
      { revision: "rev2", files: [{ path: "shop/compose.yaml", content: compose("2") }] },
    ];
  }
  desired.history = over.history ?? true;
  const journal = createMemoryJournal();
  const rt = createStubRuntime(H, [
    workload(H, "c1", {
      stack: S,
      image: { ref: "registry.example.internal/shop/web:1", digest: null },
    }),
  ]);
  const h = makeHarness({
    runtimes: new Map([[H, { port: rt, vmid: null }]]),
    stack: {
      runners: over.noRunner
        ? createDeployRunners([])
        : createDeployRunners([{ runner, stacks: [`${H}/*`] }]),
      desired: [desired],
      journal,
    },
  });
  return { h, runner, desired, journal, rt };
};

const planDeploy = (h: Harness, params?: Record<string, unknown>) =>
  h.gate.planChange(opCaller, {
    action: "stack.deploy",
    host: H,
    stack: S,
    ...(params ? { params } : {}),
  });
const planRollback = (h: Harness, revision: string) =>
  h.gate.planChange(opCaller, {
    action: "stack.rollback",
    host: H,
    stack: S,
    params: { revision },
  });
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};
const applied = async (gate: Gate, p: PlanRecord): Promise<PlanRecord> => {
  const a = await gate.approve(operator, "Op", p.id, p.version);
  return gate.applyChange(opCaller, a.id, { waitSec: 30 });
};
const logOf = async (h: Harness, planId: string): Promise<string[]> =>
  (await h.gate.taskLog(planId)).lines.map((l) => l.text);

describe("stack deploy plan", () => {
  it("targets the stack at the declared revision, with a fingerprint and no runner call", async () => {
    const { h, runner } = setup();
    const p = await planDeploy(h);
    expect(p.status).toBe("pending");
    expect(p.vmid).toBeNull();
    expect(p.target).toEqual({
      kind: "stack",
      host: H,
      stack: S,
      revision: "rev2",
      previousRevision: null,
      vmid: null,
    });
    expect(p.fingerprint).toEqual({
      host: H,
      stack: S,
      revision: "rev2",
      images: ["registry.example.internal/shop/web:1"],
      targetCounter: 0,
    });
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]).toMatchObject({ kind: "stack.deploy", status: "pending" });
    expect((p.steps[0] as unknown as { params: { command: string } }).params.command).toBe(
      `stub-deploy ${H} ${S} rev2`,
    );
    expect(p.destructive).toBe(false);
    expect(runner.deploys).toEqual([]);
  });

  it("shows every preview the runner offers, compose-diff first", async () => {
    const { h, journal } = setup();
    journal.records.push({
      id: "d0",
      host: H,
      stack: S,
      revision: "rev1",
      previousRevision: null,
      runnerId: "stub-runner",
      kind: "deploy",
      outcome: "succeeded",
      planId: "p0",
      actor: "Op",
      startedAt: "2025-12-31T00:00:00.000Z",
      finishedAt: "2025-12-31T00:01:00.000Z",
      eventCount: 0,
      lastEvents: [],
    });
    const p = await planDeploy(h);
    expect(p.previews?.map((x) => [x.kind, x.ok])).toEqual([
      ["compose-diff", true],
      ["check-diff", true],
    ]);
    const diff = p.previews?.[0]?.text ?? "";
    expect(diff).toContain("-    image: registry.example.internal/shop/web:1");
    expect(diff).toContain("+    image: registry.example.internal/shop/web:2");
    expect(p.previews?.[1]?.text).toBe("check diff text");
    expect(p.target).toMatchObject({ previousRevision: "rev1" });
    expect((await h.gate.getPlan(p.id)).previews).toEqual(p.previews);
  });

  it("shows a failed preview in place of that preview and stays approvable", async () => {
    const { h, runner } = setup();
    runner.previewFails["check-diff"] = "check mode exited with code 2";
    const p = await planDeploy(h);
    const bad = p.previews?.find((x) => x.kind === "check-diff");
    expect(bad).toMatchObject({ ok: false, text: "", error: "check mode exited with code 2" });
    const a = await h.gate.approve(operator, "Op", p.id, p.version);
    expect(a.status).toBe("approved");
  });

  it("adds dry-run when the runner offers it, and compose-diff to a runner that does not declare it", async () => {
    const { h, runner } = setup();
    runner.previews = ["dry-run"];
    const p = await planDeploy(h);
    expect(p.previews?.map((x) => x.kind)).toEqual(["compose-diff", "dry-run"]);
  });

  it("redacts a literal secret in the declared files from the compose diff", async () => {
    const { h, desired } = setup();
    desired.revisions[`${H}/${S}`] = [
      { revision: "rev1", files: [{ path: "shop/compose.yaml", content: compose("1") }] },
      {
        revision: "rev2",
        files: [
          {
            path: "shop/compose.yaml",
            content: compose("2", "    environment:\n      ADMIN_PASSWORD: hunter2\n"),
          },
        ],
      },
    ];
    const p = await planDeploy(h);
    const text = p.previews?.[0]?.text ?? "";
    expect(text).toContain("ADMIN_PASSWORD: ***");
    expect(JSON.stringify(p)).not.toContain("hunter2");
  });

  it("says up to date when the deployed revision is the target", async () => {
    const { h, journal } = setup();
    const p = await planDeploy(h);
    journal.records.push({
      id: "d1",
      host: H,
      stack: S,
      revision: "rev2",
      previousRevision: null,
      runnerId: "r",
      kind: "deploy",
      outcome: "succeeded",
      planId: "p0",
      actor: "Op",
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:01:00.000Z",
      eventCount: 0,
      lastEvents: [],
    });
    expect(p.status).toBe("pending");
    expect(await codeOf(planDeploy(h))).toBe("deploy.up_to_date");
  });

  it("refuses a stack no runner serves, and a stack the source holds no files for", async () => {
    expect(await codeOf(planDeploy(setup({ noRunner: true }).h))).toBe("deploy.no_runner");
    expect(await codeOf(planDeploy(setup({ noFiles: true }).h))).toBe("precheck-failed");
  });

  it("refuses without a stack family, a missing stack, and an unknown revision", async () => {
    const bare = makeHarness();
    expect(await codeOf(planDeploy(bare))).toBe("unsupported");
    const { h } = setup();
    expect(await codeOf(h.gate.planChange(opCaller, { action: "stack.deploy", host: H }))).toBe(
      "bad-input",
    );
    expect(await codeOf(planDeploy(h, { revision: "nope" }))).toBe("precheck-failed");
  });

  it("deploys an older declared revision when asked", async () => {
    const { h } = setup();
    const p = await planDeploy(h, { revision: "rev1" });
    expect(isStackTarget(p.target) && p.target.revision).toBe("rev1");
    expect(p.fingerprint).toMatchObject({ revision: "rev2" });
  });

  it("lets an agent plan", async () => {
    const { h } = setup();
    const p = await h.gate.planChange(agentCaller, { action: "stack.deploy", host: H, stack: S });
    expect(p.requestedBy.kind).toBe("agent");
  });
});

describe("stack apply", () => {
  it("streams the runner's events into the task log, records the deploy and ends succeeded", async () => {
    const { h, runner, journal } = setup();
    const done = await applied(h.gate, await planDeploy(h));
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]).toMatchObject({ status: "succeeded", taskRef: `stack:${H}/${S}` });
    expect(runner.deploys).toEqual([
      { host: H, stack: S, revision: "rev2", previousRevision: null, kind: "deploy" },
    ]);
    expect(await logOf(h, done.id)).toEqual(["TASK [start]", "web is up"]);
    const rec = await h.store.get<TaskLogRecord>(
      "task-log",
      `urn:infra-plane:task-log:${done.id.split(":")[3]}:0`,
    );
    expect(rec?.complete).toBe(true);
    expect(journal.records).toHaveLength(1);
    expect(journal.records[0]).toMatchObject({
      outcome: "succeeded",
      revision: "rev2",
      kind: "deploy",
      planId: done.id,
      actor: "Op",
      eventCount: 2,
    });
    expect(journal.records[0]?.lastEvents.map((e) => e.text)).toEqual([
      "TASK [start]",
      "web is up",
    ]);
  });

  it("shows events while the run is still going, then the rest", async () => {
    const { h, runner } = setup();
    let release: () => void = () => undefined;
    runner.gate = new Promise<void>((r) => {
      release = r;
    });
    const a = await h.gate.approve(operator, "Op", (await planDeploy(h)).id, 1);
    const running = await h.gate.applyChange(opCaller, a.id, { waitSec: 0 });
    expect(running.status).toBe("applying");
    let seen: string[] = [];
    for (let i = 0; i < 100 && seen.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 10));
      seen = await logOf(h, a.id);
    }
    expect(seen).toEqual(["TASK [start]"]);
    release();
    await h.gate.idle();
    expect(await logOf(h, a.id)).toEqual(["TASK [start]", "web is up"]);
    expect((await h.gate.getPlan(a.id)).outcome).toBe("succeeded");
  });

  it("ends failed with the failure recorded when the runner fails", async () => {
    const { h, runner, journal } = setup();
    runner.failWith = "web did not become healthy";
    const done = await applied(h.gate, await planDeploy(h));
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]).toMatchObject({ status: "failed" });
    expect(done.outcomeMessage).toBe("web did not become healthy");
    expect(journal.records[0]).toMatchObject({ outcome: "failed" });
    expect(journal.records[0]?.lastEvents.at(-1)).toMatchObject({ kind: "failed" });
    expect((await logOf(h, done.id)).at(-1)).toBe("web did not become healthy");
  });

  it("ends failed, not unknown, when the runner refuses to start", async () => {
    const { h, runner, journal } = setup();
    runner.throwCode = "Unreachable";
    const done = await applied(h.gate, await planDeploy(h));
    expect(done.steps[0]?.status).toBe("failed");
    expect(journal.records[0]?.outcome).toBe("failed");
  });

  it("redacts secrets from the log, the record and the step message", async () => {
    const { h, runner, journal } = setup();
    runner.script = [{ kind: "line", text: "connecting with token=abc123secret to the host" }];
    runner.failWith = "Bearer abcdef1234567890 was refused";
    const done = await applied(h.gate, await planDeploy(h));
    const all = JSON.stringify([await logOf(h, done.id), journal.records, done]);
    expect(all).not.toContain("abc123secret");
    expect(all).not.toContain("abcdef1234567890");
    expect(all).toContain("[redacted]");
  });

  it("refuses with drift when a new revision was declared after planning", async () => {
    const { h, desired } = setup();
    const p = await h.gate.approve(operator, "Op", (await planDeploy(h)).id, 1);
    desired.revisions[`${H}/${S}`]?.push({
      revision: "rev3",
      files: [{ path: "shop/compose.yaml", content: compose("3") }],
    });
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("drift");
    expect((await h.gate.getPlan(p.id)).status).toBe("invalid");
  });

  it("refuses with drift when a running image changed after planning", async () => {
    const { h, rt } = setup();
    const p = await h.gate.approve(operator, "Op", (await planDeploy(h)).id, 1);
    rt.workloads[0] = workload(H, "c1", {
      stack: S,
      image: { ref: "registry.example.internal/shop/web:9", digest: null },
    });
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("drift");
  });

  it("refuses the second of two plans once the first applied", async () => {
    const { h } = setup();
    const a = await h.gate.approve(operator, "Op", (await planDeploy(h)).id, 1);
    const b = await h.gate.approve(operator, "Op", (await planDeploy(h)).id, 1);
    await h.gate.applyChange(opCaller, a.id, { waitSec: 30 });
    expect(await codeOf(h.gate.applyChange(opCaller, b.id))).toBe("drift");
  });

  it("closes a deploy record left running when start-up recovery finds the plan applying", async () => {
    const { h, journal, runner } = setup();
    let release: () => void = () => undefined;
    runner.gate = new Promise<void>((r) => {
      release = r;
    });
    const a = await h.gate.approve(operator, "Op", (await planDeploy(h)).id, 1);
    await h.gate.applyChange(opCaller, a.id, { waitSec: 0 });
    expect(journal.records[0]?.outcome).toBe("running");
    // A second gate over the same store plays the restarted process.
    const { createGate } = await import("../src/app/gate.js");
    const again = createGate({
      store: h.store,
      hypervisor: h.hv,
      audit: h.audit,
      clock: h.now,
      adapter: "stub",
      stack: { runners: createDeployRunners([]), desired: [], journal },
    });
    expect(await again.recover()).toBe(1);
    expect(journal.records[0]?.outcome).toBe("failed");
    release();
    await h.gate.idle();
  });
});

describe("stack rollback", () => {
  const rec = (revision: string, outcome: "succeeded" | "failed", at: string) => ({
    id: `d-${revision}-${at}`,
    host: H,
    stack: S,
    revision,
    previousRevision: null,
    runnerId: "r",
    kind: "deploy" as const,
    outcome,
    planId: "p",
    actor: "Op",
    startedAt: at,
    finishedAt: at,
    eventCount: 0,
    lastEvents: [],
  });

  it("plans a return to a revision deployed before, with its previews", async () => {
    const { h, journal } = setup();
    journal.records.push(rec("rev1", "succeeded", "2026-01-01T00:00:00.000Z"));
    journal.records.push(rec("rev2", "succeeded", "2026-01-02T00:00:00.000Z"));
    const p = await planRollback(h, "rev1");
    expect(p.action).toBe("stack.rollback");
    expect(p.target).toMatchObject({ kind: "stack", revision: "rev1", previousRevision: "rev2" });
    expect(p.steps[0]?.kind).toBe("stack.rollback");
    expect(p.previews?.map((x) => x.kind)).toEqual(["compose-diff", "check-diff"]);
    const done = await applied(h.gate, p);
    expect(done.outcome).toBe("succeeded");
    expect(journal.records.at(-1)).toMatchObject({ kind: "rollback", revision: "rev1" });
  });

  it("refuses a revision never deployed successfully, and the one already running", async () => {
    const { h, journal } = setup();
    journal.records.push(rec("rev1", "failed", "2026-01-01T00:00:00.000Z"));
    journal.records.push(rec("rev2", "succeeded", "2026-01-02T00:00:00.000Z"));
    expect(await codeOf(planRollback(h, "rev1"))).toBe("precheck-failed");
    expect(await codeOf(planRollback(h, "rev2"))).toBe("deploy.up_to_date");
  });

  it("is unsupported when the source cannot serve the old revision", async () => {
    const { h, journal } = setup({ history: false });
    journal.records.push(rec("rev1", "succeeded", "2026-01-01T00:00:00.000Z"));
    journal.records.push(rec("rev2", "succeeded", "2026-01-02T00:00:00.000Z"));
    expect(await codeOf(planRollback(h, "rev1"))).toBe("unsupported");
  });
});
