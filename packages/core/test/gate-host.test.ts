// Spec 063 T001: the host.patch family (D4, D5). Plan time collects fresh facts and lists the
// pending packages in scope; the plan is refused with none, for a target with no patch config, and
// for a node; the fingerprint is a hash of the pending set; the risky guard puts the safety
// snapshot first; apply runs host.patch then hygiene.recollect; the outcome carries what changed and
// whether a reboot is now required. Agents propose and never approve.
import type { HostFacts } from "@infra-plane/contracts";
import { PLAN_ACTIONS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { patchOutcomeOf } from "../src/app/gate-host.js";
import type { HostFactsRecord } from "../src/app/hygiene/records.js";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import { RISKY_ACTIONS } from "../src/domain/risk.js";
import type { HostErrorWord } from "../src/ports/host-facts.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import {
  createStubHostActions,
  patchResultOf,
  type StubHostActions,
} from "./support/stub-host-actions.js";
import { createStubHosts, factsOf, type StubHosts } from "./support/stub-hosts.js";

const SAFETY = /^ip-safety-[0-9a-f]{8}$/;

const updates = (
  items: ReadonlyArray<[name: string, version: string, security: boolean]>,
): NonNullable<HostFacts["updates"]> => ({
  pending: items.length,
  security: items.filter((i) => i[2]).length,
  items: items.map(([name, version, security]) => ({ name, version, security })),
  truncated: false,
});

const PENDING = updates([
  ["openssl", "3.0.2-2", true],
  ["libssl3", "3.0.2-2", true],
  ["vim", "9.0-1", false],
]);

interface Setup {
  h: Harness;
  hosts: StubHosts;
  actions: StubHostActions;
}

const setup = (over: { patchable?: string[]; withHostPatch?: boolean } = {}): Setup => {
  const hosts = createStubHosts(["vm:101", "vm:102", "node:pve-example"], () => new Date(0));
  const actions = createStubHostActions(over.patchable ?? ["vm:101", "vm:102"]);
  for (const entity of ["vm:101", "vm:102", "node:pve-example"]) {
    hosts.script.set(entity, factsOf(entity, new Date(0), { updates: PENDING }));
  }
  const h = makeHarness(
    over.withHostPatch === false ? {} : { hostPatch: { actions, facts: hosts } },
  );
  // After a successful patch the facts stub reports what the host would: nothing pending.
  actions.onPatched = (entity, scope) => {
    const rest = scope === "security" ? PENDING.items.filter((i) => !i.security) : [];
    hosts.script.set(
      entity,
      factsOf(entity, new Date(0), {
        updates: updates(rest.map((i) => [i.name, i.version, i.security])),
      }),
    );
  };
  return { h, hosts, actions };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const planPatch = (s: Setup, params: Record<string, unknown> = { scope: "security" }) =>
  s.h.gate.planChange(opCaller, { action: "host.patch", vmid: 101, params });

const approveAndApply = async (s: Setup, plan: PlanRecord): Promise<PlanRecord> => {
  const approved = await s.h.gate.approve(operator, "Op", plan.id, plan.version);
  const applied = await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
  await s.h.gate.idle();
  return s.h.gate.getPlan(applied.id);
};

describe("the risk table", () => {
  it("lists host.patch as an action and as risky", () => {
    expect(PLAN_ACTIONS).toContain("host.patch");
    expect(RISKY_ACTIONS["host.patch"]).toBe(true);
  });
});

describe("planning host.patch", () => {
  it("collects fresh facts, lists the pending packages in scope, and adds the safety snapshot first", async () => {
    const s = setup();
    const p = await planPatch(s);
    expect(s.hosts.collected).toEqual(["vm:101"]);
    expect(p.action).toBe("host.patch");
    expect(p.params).toEqual({ scope: "security" });
    expect(p.vmid).toBe(101);
    expect(p.target).toMatchObject({ vmid: 101, node: "node-a", name: "web" });
    expect(p.destructive).toBe(false);
    expect(p.steps.map((x) => [x.index, x.kind])).toEqual([
      [0, "snapshot.create"],
      [1, "host.patch"],
      [2, "hygiene.recollect"],
    ]);
    expect(String(p.steps[0]?.params.name)).toMatch(SAFETY);
    expect(p.steps[1]?.params).toMatchObject({
      entity: "vm:101",
      scope: "security",
      count: 2,
      packages: [
        { name: "openssl", version: "3.0.2-2", security: true },
        { name: "libssl3", version: "3.0.2-2", security: true },
      ],
    });
    expect(p.steps[2]?.params).toMatchObject({ entity: "vm:101" });
    expect(p.expectedResult).toMatch(/2 security updates|2 packages/);
    expect(p.expectedResult).toMatch(/safety snapshot/);
    expect(p.status).toBe("pending");
  });

  it("scope all lists every pending package", async () => {
    const s = setup();
    const p = await planPatch(s, { scope: "all" });
    expect(p.steps[1]?.params).toMatchObject({ scope: "all", count: 3 });
    expect(p.steps[1]?.params.packages).toHaveLength(3);
  });

  it("the fingerprint is a hash of the pending set: stable for the same set, different for another", async () => {
    const s = setup();
    const a = await planPatch(s);
    const b = await planPatch(s);
    expect(a.fingerprint).toMatchObject({ pending: 2 });
    const hashA = (a.fingerprint as { pendingHash: string }).pendingHash;
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect((b.fingerprint as { pendingHash: string }).pendingHash).toBe(hashA);
    const all = await planPatch(s, { scope: "all" });
    expect((all.fingerprint as { pendingHash: string }).pendingHash).not.toBe(hashA);
  });

  it("a host given as vm:<vmid> plans the same as the vmid", async () => {
    const s = setup();
    const p = await s.h.gate.planChange(opCaller, {
      action: "host.patch",
      host: "vm:102",
      params: { scope: "all" },
    });
    expect(p.vmid).toBe(102);
    expect(p.target).toMatchObject({ vmid: 102, name: "db" });
    expect(p.steps[1]?.params).toMatchObject({ entity: "vm:102" });
  });

  it("is refused when nothing is pending in scope, with the facts' own words", async () => {
    const s = setup();
    s.hosts.script.set("vm:101", factsOf("vm:101", new Date(0)));
    expect(await codeOf(planPatch(s))).toBe("precheck-failed");
    s.hosts.script.set(
      "vm:101",
      factsOf("vm:101", new Date(0), { updates: updates([["vim", "9.0-1", false]]) }),
    );
    expect(await codeOf(planPatch(s, { scope: "security" }))).toBe("precheck-failed");
    expect(await codeOf(planPatch(s, { scope: "all" }))).toBe("no error");
  });

  it("is refused when the pending updates could not be read", async () => {
    const s = setup();
    s.hosts.script.set("vm:101", factsOf("vm:101", new Date(0), { updates: null }));
    expect(await codeOf(planPatch(s))).toBe("precheck-failed");
  });

  it("is refused when the target has no patch config, and nothing is collected", async () => {
    const s = setup({ patchable: ["vm:102"] });
    const err = await planPatch(s).catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("unsupported");
    expect((err as Error).message).toMatch(/patch/i);
    expect(s.hosts.collected).toEqual([]);
  });

  it("is refused as unsupported when no host-actions port is configured", async () => {
    const s = setup({ withHostPatch: false });
    expect(await codeOf(planPatch(s))).toBe("unsupported");
  });

  it("refuses a node: the guard needs a VM to snapshot", async () => {
    const s = setup({ patchable: ["vm:101", "node:pve-example"] });
    const err = await s.h.gate
      .planChange(opCaller, {
        action: "host.patch",
        host: "node:pve-example",
        params: { scope: "all" },
      })
      .catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("unsupported");
    expect((err as Error).message).toMatch(/node/i);
    expect(s.actions.calls).toEqual([]);
  });

  it("refuses when the hypervisor cannot take a safety snapshot", async () => {
    const s = setup();
    s.h.hv.caps = { ...s.h.hv.caps, snapshots: { ...s.h.hv.caps.snapshots, create: false } };
    expect(await codeOf(planPatch(s))).toBe("unsupported");
  });

  it("refuses a VM the hypervisor does not know", async () => {
    const s = setup({ patchable: ["vm:999"] });
    expect(
      await codeOf(
        s.h.gate.planChange(opCaller, {
          action: "host.patch",
          vmid: 999,
          params: { scope: "all" },
        }),
      ),
    ).toBe("not-found");
  });

  it("refuses bad input: scope, extra params, no target, both targets, a workload id, a bad host", async () => {
    const s = setup();
    expect(await codeOf(planPatch(s, {}))).toBe("bad-input");
    expect(await codeOf(planPatch(s, { scope: "kernel" }))).toBe("bad-input");
    expect(await codeOf(planPatch(s, { scope: "all", extra: 1 }))).toBe("bad-input");
    const go = (input: Record<string, unknown>) =>
      codeOf(
        s.h.gate.planChange(opCaller, { action: "host.patch", params: { scope: "all" }, ...input }),
      );
    expect(await go({})).toBe("bad-input");
    expect(await go({ vmid: 101, host: "vm:101" })).toBe("bad-input");
    expect(await go({ vmid: 101, workloadId: "w" })).toBe("bad-input");
    expect(await go({ host: "web" })).toBe("bad-input");
  });

  it("maps a failed collection: unreachable and timeout are unreachable, the rest are precheck failures", async () => {
    const s = setup();
    const expected: Record<HostErrorWord, string> = {
      unreachable: "unreachable",
      timeout: "unreachable",
      unauthorized: "precheck-failed",
      "host-key-mismatch": "precheck-failed",
      unsupported: "precheck-failed",
    };
    for (const [word, code] of Object.entries(expected)) {
      s.hosts.script.set("vm:101", word as HostErrorWord);
      expect(await codeOf(planPatch(s))).toBe(code);
    }
  });

  it("an agent can propose the plan; the plan is pending until an operator approves", async () => {
    const s = setup();
    const p = await s.h.gate.planChange(agentCaller, {
      action: "host.patch",
      vmid: 101,
      params: { scope: "security" },
    });
    expect(p.status).toBe("pending");
    expect(p.requestedBy).toEqual(agentCaller.actor);
    expect(s.actions.calls).toEqual([]);
  });
});

describe("approval", () => {
  it("an agent cannot approve or reject a patch plan, by any route", async () => {
    const s = setup();
    const p = await planPatch(s);
    for (const via of [undefined, "chat", "plan-page"] as const) {
      const opts = via ? { via } : undefined;
      expect(
        await codeOf(s.h.gate.approve(agentCaller.actor, "Agent", p.id, p.version, opts)),
      ).toBe("not-operator");
      expect(await codeOf(s.h.gate.reject(agentCaller.actor, "Agent", p.id, p.version, opts))).toBe(
        "not-operator",
      );
    }
    expect((await s.h.gate.getPlan(p.id)).status).toBe("pending");
  });

  it("apply is refused until an operator has approved, and nothing is patched", async () => {
    const s = setup();
    const p = await planPatch(s);
    expect(await codeOf(s.h.gate.applyChange(agentCaller, p.id))).toBe("not-approved");
    expect(s.actions.calls).toEqual([]);
  });
});

describe("applying host.patch", () => {
  it("takes the safety snapshot, patches once, re-collects, and records what changed", async () => {
    const s = setup();
    s.actions.script.set(
      "vm:101",
      patchResultOf({
        changed: [
          { name: "openssl", from: "3.0.2-1", to: "3.0.2-2" },
          { name: "libssl3", from: "3.0.2-1", to: "3.0.2-2" },
        ],
        changedCount: 2,
      }),
    );
    const p = await planPatch(s);
    const done = await approveAndApply(s, p);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps.map((x) => x.status)).toEqual(["succeeded", "succeeded", "succeeded"]);
    expect(s.h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot"]);
    expect(s.actions.calls).toHaveLength(1);
    expect(s.actions.calls[0]).toMatchObject({ entity: "vm:101", scope: "security" });
    // The re-collect stored fresh facts, so a read shows the change.
    const records = (
      await s.h.store.query<HostFactsRecord>(
        "host-facts",
        { where: { entity: "vm:101" } },
        { limit: 10 },
      )
    ).items;
    expect(records).toHaveLength(1);
    expect(records[0]?.facts?.updates?.security).toBe(0);
    expect(patchOutcomeOf(done)).toMatchObject({
      outcome: "succeeded",
      rebootRequired: false,
      changedCount: 2,
      changed: [
        { name: "openssl", from: "3.0.2-1", to: "3.0.2-2" },
        { name: "libssl3", from: "3.0.2-1", to: "3.0.2-2" },
      ],
    });
  });

  it("reboot required in the patch result shows in the outcome, to offer a vm.reboot plan", async () => {
    const s = setup();
    s.actions.script.set("vm:101", patchResultOf({ rebootRequired: true }));
    const done = await approveAndApply(s, await planPatch(s));
    expect(done.outcome).toBe("succeeded");
    expect(patchOutcomeOf(done)?.rebootRequired).toBe(true);
    // Reboot stays separate: no reboot call was made.
    expect(s.h.hv.calls.map((c) => c.action)).not.toContain("reboot");
  });

  it("the fresh facts saying reboot required counts too", async () => {
    const s = setup();
    s.actions.onPatched = (entity) => {
      s.hosts.script.set(
        entity,
        factsOf(entity, new Date(0), {
          updates: updates([]),
          reboot: { required: true, reason: "new kernel" },
        }),
      );
    };
    const done = await approveAndApply(s, await planPatch(s));
    expect(patchOutcomeOf(done)).toMatchObject({ rebootRequired: true });
  });

  it("a package manager that fails partway fails the plan, still re-collects, keeps the snapshot and never retries", async () => {
    const s = setup();
    s.actions.script.set(
      "vm:101",
      patchResultOf({ outcome: "failed", exitStatus: 100, output: ["E: dpkg returned an error"] }),
    );
    const done = await approveAndApply(s, await planPatch(s));
    expect(done.outcome).toBe("failed");
    expect(done.steps.map((x) => x.status)).toEqual(["succeeded", "failed", "succeeded"]);
    expect(s.actions.calls).toHaveLength(1);
    expect(s.h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot"]);
    expect(done.steps[1]?.message).toContain("dpkg returned an error");
    expect(patchOutcomeOf(done)).toMatchObject({ outcome: "failed" });
    const records = await s.h.store.query(
      "host-facts",
      { where: { entity: "vm:101" } },
      { limit: 5 },
    );
    expect(records.items).toHaveLength(1);
  });

  it("an error word before the script ran fails the step; a timeout leaves it unknown", async () => {
    for (const [word, status, outcome] of [
      ["unauthorized", "failed", "failed"],
      ["host-key-mismatch", "failed", "failed"],
      ["unsupported", "failed", "failed"],
      ["timeout", "unknown", "unknown"],
      ["unreachable", "unknown", "unknown"],
    ] as const) {
      const s = setup();
      s.actions.script.set("vm:101", word);
      const done = await approveAndApply(s, await planPatch(s));
      expect(done.steps[1]?.status).toBe(status);
      expect(done.outcome).toBe(outcome);
      expect(done.steps[1]?.message).toContain(word);
      expect(s.actions.calls).toHaveLength(1);
    }
  });

  it("a failed safety snapshot stops the plan: nothing is patched and nothing is re-collected", async () => {
    const s = setup();
    s.h.hv.script({ final: "failed", message: "no space" });
    const done = await approveAndApply(s, await planPatch(s));
    expect(done.outcome).toBe("failed");
    expect(done.steps.map((x) => x.status)).toEqual(["failed", "skipped", "skipped"]);
    expect(s.actions.calls).toEqual([]);
    const records = await s.h.store.query(
      "host-facts",
      { where: { entity: "vm:101" } },
      { limit: 5 },
    );
    expect(records.items).toEqual([]);
  });

  it("a re-collect that fails after a good patch leaves the outcome unknown, not failed", async () => {
    const s = setup();
    s.actions.onPatched = (entity) => {
      s.hosts.script.set(entity, "unreachable");
    };
    const done = await approveAndApply(s, await planPatch(s));
    expect(done.steps[1]?.status).toBe("succeeded");
    expect(done.steps[2]?.status).toBe("unknown");
    expect(done.outcome).toBe("unknown");
    expect(patchOutcomeOf(done)).toMatchObject({ outcome: "succeeded", changedCount: 1 });
  });

  it("gives the patch step the gate's step deadline", async () => {
    const s = setup();
    await approveAndApply(s, await planPatch(s));
    const call = s.actions.calls[0];
    expect(call).toBeDefined();
    expect((call?.deadline.getTime() ?? 0) - s.h.now().getTime()).toBeGreaterThan(60_000);
  });
});

describe("drift", () => {
  it("a different pending set at apply time is drift: the apply is refused and the plan is invalid", async () => {
    const s = setup();
    const p = await planPatch(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    s.hosts.script.set(
      "vm:101",
      factsOf("vm:101", new Date(0), {
        updates: updates([
          ["openssl", "3.0.2-2", true],
          ["libssl3", "3.0.2-2", true],
          ["tzdata", "2024b", true],
          ["vim", "9.0-1", false],
        ]),
      }),
    );
    const err = await s.h.gate.applyChange(opCaller, approved.id).catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("drift");
    expect((err as Error).message).toMatch(/pending/);
    expect((await s.h.gate.getPlan(p.id)).status).toBe("invalid");
    expect(s.actions.calls).toEqual([]);
    expect(s.h.hv.calls).toEqual([]);
  });

  it("a newer version of the same package is drift too", async () => {
    const s = setup();
    const approved = await s.h.gate.approve(operator, "Op", ...(await planArgs(s)));
    s.hosts.script.set(
      "vm:101",
      factsOf("vm:101", new Date(0), {
        updates: updates([
          ["openssl", "3.0.2-3", true],
          ["libssl3", "3.0.2-2", true],
          ["vim", "9.0-1", false],
        ]),
      }),
    );
    expect(await codeOf(s.h.gate.applyChange(opCaller, approved.id))).toBe("drift");
  });

  it("a change outside the pending set (the non-security packages, accounts) is not drift", async () => {
    const s = setup();
    const p = await planPatch(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    s.hosts.script.set(
      "vm:101",
      factsOf("vm:101", new Date(0), {
        updates: updates([
          ["openssl", "3.0.2-2", true],
          ["libssl3", "3.0.2-2", true],
          ["curl", "8.0", false],
        ]),
        accounts: [],
      }),
    );
    const applied = await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await s.h.gate.idle();
    expect((await s.h.gate.getPlan(applied.id)).outcome).toBe("succeeded");
  });

  it("a host that cannot be collected at apply time refuses the apply without invalidating the plan", async () => {
    const s = setup();
    const p = await planPatch(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    s.hosts.script.set("vm:101", "unreachable");
    expect(await codeOf(s.h.gate.applyChange(opCaller, approved.id))).toBe("unreachable");
    expect((await s.h.gate.getPlan(p.id)).status).toBe("approved");
  });

  it("another patch applied to the same host since planning invalidates the plan", async () => {
    const s = setup();
    const a = await planPatch(s);
    const b = await planPatch(s);
    const apprA = await s.h.gate.approve(operator, "Op", a.id, a.version);
    const apprB = await s.h.gate.approve(operator, "Op", b.id, b.version);
    await s.h.gate.applyChange(opCaller, apprA.id, { waitSec: 5 });
    await s.h.gate.idle();
    // The first apply changed the facts, so the second sees drift before it can see the counter.
    s.hosts.script.set("vm:101", factsOf("vm:101", new Date(0), { updates: PENDING }));
    expect(["drift", "invalid"]).toContain(await codeOf(s.h.gate.applyChange(opCaller, apprB.id)));
  });
});

const planArgs = async (s: Setup): Promise<[string, number]> => {
  const p = await planPatch(s);
  return [p.id, p.version];
};
