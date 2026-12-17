// Spec 184 T002: the policy-hints miner over seeded audit windows (store-memory). Synthetic data
// only: vm 900, demo-web, example.internal.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ApprovalRecord } from "../src/app/gate.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { RETRO_MINERS } from "../src/app/retrospective/index.js";
import { policyHintsMiner } from "../src/app/retrospective/miners/policy-hints.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { MinerContext } from "../src/app/retrospective/types.js";
import { readAuditWindow } from "../src/app/retrospective/window.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { createRig, operator, type Rig } from "./support/retro-fixtures.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const agent = { kind: "agent", keyId: "demo-agent" } as const;

const ctxOf = (rig: Rig, over: Partial<MinerContext> = {}): MinerContext => ({
  now: rig.now,
  records: { get: (t, id) => rig.store.get(t, id) },
  gapMinQuestions: 3,
  validatePolicy: () => true,
  ...over,
});

const windowOf = async (rig: Rig) => {
  const r = await readAuditWindow(rig.store, { anchor: null, now: rig.now, windowDays: 7 });
  if (!r.ok || !r.window) throw new Error("no window");
  return r.window;
};

const deny = (
  rig: Rig,
  over: { resource?: string; policyIds?: string[]; tool?: string; action?: string } = {},
) => {
  const resource = over.resource ?? "vm:900";
  const policyIds = over.policyIds ?? [];
  const action = over.action ?? "tool:plan_change";
  const wouldDeny = over.tool === "authz.would_deny";
  return rig.row({
    actor: agent,
    surface: "mcp",
    kind: "change",
    tool: over.tool ?? "authz.denied",
    target: { action, resource, via: "plan_change" },
    args: { action, resource, policyIds },
    outcome: wouldDeny ? "allowed" : "refused",
    authz: { decision: wouldDeny ? "allow" : "deny", policyIds },
  });
};

/** n denials spread over `days` days. */
const denials = async (
  rig: Rig,
  n: number,
  days: number,
  over: Parameters<typeof deny>[1] = {},
) => {
  for (let i = 0; i < n; i++) {
    await deny(rig, over);
    rig.advance(days === 1 ? HOUR : Math.floor((days * DAY) / n));
  }
};

describe("policyHintsMiner: repeated denials (D2)", () => {
  it("5 denials of one request across 2 days give one missing-permit hint citing them", async () => {
    const rig = createRig();
    await denials(rig, 5, 2);
    const out = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    const f = out[0];
    expect(f?.kind).toBe("policy-hint");
    expect(f?.facts).toMatchObject({
      principal: "AgentKey::demo-agent",
      action: "tool:plan_change",
      resource: "vm:900",
      count: 5,
      days: 2,
      logOnly: false,
    });
    expect(f?.facts.policyIds).toEqual([]);
    expect(f?.evidence).toHaveLength(5);
    const seqs = f?.evidence.map((e) => e.seq) ?? [];
    expect([...seqs].sort((a, b) => b - a)).toEqual(seqs);
    const action = f?.proposal.action;
    if (action?.kind !== "policy-hint") throw new Error("kind");
    expect(action.hint).toBe("missing-permit");
    expect(f?.proposal.title).toMatch(/Missing permit\?/);
  });

  it("4 denials, or 5 within one day, give no hint; the minimum is configurable", async () => {
    const rig = createRig();
    await denials(rig, 4, 2);
    const w4 = await windowOf(rig);
    expect(await policyHintsMiner.mine(w4, ctxOf(rig))).toEqual([]);
    expect(await policyHintsMiner.mine(w4, ctxOf(rig, { hintDenyMin: 4 }))).toHaveLength(1);

    const rig2 = createRig();
    await denials(rig2, 5, 1);
    expect(await policyHintsMiner.mine(await windowOf(rig2), ctxOf(rig2))).toEqual([]);
  });

  it("counts log-only would-deny rows and says so", async () => {
    const rig = createRig();
    await denials(rig, 5, 2, { tool: "authz.would_deny", policyIds: ["trial-no-reboots"] });
    const out = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    expect(out[0]?.facts).toMatchObject({ logOnly: true, count: 5 });
    expect(out[0]?.facts.policyIds).toEqual(["trial-no-reboots"]);
  });

  it("a forbid-denied group says blocked by the forbid and offers no permit", async () => {
    const rig = createRig();
    await denials(rig, 5, 2, { policyIds: ["forbid-agent-decides"] });
    const out = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    const f = out[0];
    expect(f?.facts.policyIds).toEqual(["forbid-agent-decides"]);
    expect(f?.proposal.title).toContain("blocked by forbid forbid-agent-decides");
    const action = f?.proposal.action;
    if (action?.kind !== "policy-hint") throw new Error("kind");
    expect(action.cedar).toBe("");
    expect(action.explanation).toContain("forbid-agent-decides");
  });

  it("groups different principals and actions apart", async () => {
    const rig = createRig();
    await denials(rig, 5, 2);
    await denials(rig, 5, 2, { action: "tool:get_vm", resource: "vm:901" });
    const out = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(2);
    expect(new Set(out.map((f) => f.key)).size).toBe(2);
  });

  it("groups stacks of one host under the host when several ids share it", async () => {
    const rig = createRig();
    for (let i = 0; i < 6; i++) {
      await deny(rig, { resource: `stack:demo-web/s${i % 2}`, action: "tool:stack_status" });
      rig.advance(10 * HOUR);
    }
    const out = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    expect(out[0]?.facts).toMatchObject({ resource: "host:demo-web", count: 6, grouped: true });
  });

  it("ignores allowed rows and rows from non-operator, non-agent actors", async () => {
    const rig = createRig();
    for (let i = 0; i < 6; i++) {
      await rig.row({
        actor: { kind: "system" },
        kind: "change",
        tool: "authz.denied",
        args: { action: "read", resource: "estate", policyIds: [] },
        authz: { decision: "deny", policyIds: [] },
        outcome: "refused",
      });
      rig.advance(10 * HOUR);
    }
    expect(await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("has a stable key across windows", async () => {
    const rig = createRig();
    await denials(rig, 5, 2);
    const a = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    const b = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(a[0]?.key).toBe(b[0]?.key);
  });
});

/** One plan proposed, approved (at the stated plan version) and finished, with its audit rows. */
const approved = async (
  rig: Rig,
  n: number,
  over: {
    action?: PlanRecord["action"];
    destructive?: boolean;
    outcome?: PlanRecord["outcome"];
    planVersion?: number;
    reject?: boolean;
    who?: typeof operator;
  } = {},
) => {
  const id = `plan-${n}`;
  const createdAt = rig.now;
  const plan = {
    id,
    version: 3,
    createdAt,
    action: over.action ?? "vm.reboot",
    target: { adapter: "fake", node: "n1", vmid: 900, name: "demo-web" },
    vmid: 900,
    params: {},
    requestedBy: agent,
    fingerprint: {},
    steps: [],
    destructive: over.destructive ?? false,
    expectedResult: "ok",
    status: "applied",
    expiresAt: new Date(createdAt.getTime() + DAY).toISOString(),
    updatedAt: createdAt.toISOString(),
    approvalId: `approval-${n}`,
    outcome: over.outcome ?? "succeeded",
    outcomeMessage: null,
  } as unknown as PlanRecord;
  await rig.store.put("plan", plan as never);
  rig.advance(10 * 60_000);
  const approval: ApprovalRecord = {
    id: `approval-${n}`,
    version: 1,
    createdAt: rig.now,
    planId: id,
    decision: over.reject ? "reject" : "approve",
    operator: { subject: "op-1", issuer: "https://idp.test", displayName: "Demo Operator" },
    planVersion: over.planVersion ?? 1,
    decidedAt: rig.now.toISOString(),
  };
  await rig.store.put("approval", approval as never);
  await rig.row({
    actor: over.who ?? operator,
    kind: "change",
    tool: over.reject ? "reject" : "approve",
    planId: id,
    target: { vmid: 900 },
    args: { planVersion: over.planVersion ?? 1 },
    outcome: "succeeded",
  });
  rig.advance(HOUR);
};

describe("policyHintsMiner: unchanged approvals (D3)", () => {
  it("10 unchanged approvals of a reversible plan give an autonomy-candidate hint", async () => {
    const rig = createRig();
    for (let i = 0; i < 10; i++) await approved(rig, i);
    const out = await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    const f = out[0];
    expect(f?.facts).toMatchObject({ action: "vm.reboot", targetKind: "vm", count: 10 });
    expect(f?.facts.approvers).toEqual(["operator:https://idp.test|op-1"]);
    expect(f?.facts.medianApprovalDelayMin).toBe(10);
    const a = f?.proposal.action;
    if (a?.kind !== "policy-hint") throw new Error("kind");
    expect(a.hint).toBe("autonomy-candidate");
    expect(f?.proposal.title).toContain("Candidate for agent autonomy (TASK-78)");
    expect(f?.evidence).toHaveLength(10);
  });

  it("9 approvals, or a configured lower minimum, decide the count", async () => {
    const rig = createRig();
    for (let i = 0; i < 9; i++) await approved(rig, i);
    const w = await windowOf(rig);
    expect(await policyHintsMiner.mine(w, ctxOf(rig))).toEqual([]);
    expect(await policyHintsMiner.mine(w, ctxOf(rig, { hintApproveMin: 9 }))).toHaveLength(1);
  });

  it("an edited plan (version moved), a failed apply or a destructive plan does not count", async () => {
    const rig = createRig();
    for (let i = 0; i < 6; i++) await approved(rig, i);
    for (let i = 6; i < 8; i++) await approved(rig, i, { planVersion: 2 });
    for (let i = 8; i < 10; i++) await approved(rig, i, { outcome: "failed" });
    expect(await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);

    const rig2 = createRig();
    for (let i = 0; i < 10; i++) await approved(rig2, i, { destructive: true });
    expect(await policyHintsMiner.mine(await windowOf(rig2), ctxOf(rig2))).toEqual([]);
    const rig3 = createRig();
    for (let i = 0; i < 10; i++) await approved(rig3, i, { action: "snapshot.rollback" });
    expect(await policyHintsMiner.mine(await windowOf(rig3), ctxOf(rig3))).toEqual([]);
  });

  it("one rejection of the same action and target kind in the window rules it out", async () => {
    const rig = createRig();
    for (let i = 0; i < 10; i++) await approved(rig, i);
    await approved(rig, 99, { reject: true });
    expect(await policyHintsMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });
});

describe("accepting a policy hint (D4, SC2)", () => {
  it("only marks it noted: no policy store write, policy file untouched, no review opened", async () => {
    const rig = createRig();
    await denials(rig, 5, 2);
    const dir = mkdtempSync(join(tmpdir(), "policy-"));
    const file = join(dir, "policies.cedar");
    writeFileSync(file, '@id("keep")\nforbid (principal, action, resource);\n');
    const before = readFileSync(file, "utf8");

    const writes: string[] = [];
    const note = <T>(t: string, run: () => T): T => {
      writes.push(t);
      return run();
    };
    const store = {
      ...rig.store,
      put: (t: never, r: never) => note(t, () => rig.store.put(t, r)),
      compareAndSet: (t: never, id: string, v: number, n: never) =>
        note(t, () => rig.store.compareAndSet(t, id, v, n)),
      append: (t: never, b: never) => note(t, () => rig.store.append(t, b)),
      transact: (fn: never) => note("transact", () => rig.store.transact(fn)),
    } as unknown as typeof rig.store;

    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "policy-hints" }, [
      ...RETRO_MINERS.map((m) => m.id),
    ]);
    const runner = createRetroRunner({
      store,
      clock: rig.clock,
      miners: RETRO_MINERS,
      config,
      validatePolicy: () => true,
    });
    const service = createRetroService({
      store,
      clock: rig.clock,
      runner,
      audit: rig.audit,
      inbox: { openResearch: async () => ({}) as never },
      evalDrafts: { create: async () => ({}) as never },
    });
    const out = await service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    expect(out.run.proposals).toHaveLength(1);
    const action = out.run.proposals[0]?.action;
    if (action?.kind !== "policy-hint") throw new Error("kind");
    expect(action.cedar).toContain("permit (");

    writes.length = 0;
    const done = await service.accept(operator, out.run.id, "p1");
    expect(done.proposal.state).toBe("accepted");
    expect(done.proposal.decidedBy).toBe("operator:https://idp.test|op-1");
    expect(done.proposal.decidedAt).not.toBeNull();
    expect(done.proposal.resultId).toBeNull();
    // The only writes are the run record's decision; never a policy or binding record.
    expect(new Set(writes)).toEqual(new Set(["retro-run"]));
    for (const t of ["authz-binding", "authz-person"] as const) {
      const page = await rig.store.query(t, {}, { limit: 5 });
      expect(page.items).toEqual([]);
    }
    expect(readFileSync(file, "utf8")).toBe(before);
    // The snippet is still on the proposal for the page to show.
    expect(done.proposal.action).toEqual(action);
  });
});
