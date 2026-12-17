// Spec 076 T009: the `iac` action family: plan with a table preview, fingerprint and drift, a
// risky plan needing a reason, operator-only apply, the behind refusal, stale plans, progress in
// the task log and the apply records with their timeline events.
import { provisioningProfileSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createProvisioningService } from "../src/app/provisioning/service.js";
import { createProvisioningEventSource } from "../src/app/timeline-provisioning.js";
import { isGateError, isIacTarget } from "../src/domain/plan.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubForge, pr as stubPr } from "./support/stub-forge.js";
import { stubForgeChange } from "./support/stub-forge-change.js";
import { createStubHypervisor } from "./support/stub-hypervisor.js";
import { type StubIac, stubIac } from "./support/stub-iac.js";

const REPO = "example/iac";

const setup = (
  over: { withIac?: boolean; sandbox?: import("../src/app/sandbox/checks.js").SandboxChecks } = {},
) => {
  const store = createMiniStore();
  const iac = stubIac(["main"]);
  iac.history = ["rev-1", "rev-2"];
  iac.pending = [{ addr: "stub_vm.web-a", action: "create" }];
  const forge = stubForgeChange();
  forge.files.set(`${REPO}@main:t.tmpl`, 'resource "stub_vm" "{{name}}" {}\n');
  const history = createStubForge({});
  const svc = createProvisioningService({
    store,
    clock: () => new Date("2026-12-12T10:00:00.000Z"),
    profiles: [
      provisioningProfileSchema.parse({
        id: "demo",
        label: "Demo",
        workspace: "main",
        repo: REPO,
        path: "vms/{name}.tf",
        template: "t.tmpl",
        fields: [{ name: "name", type: "string" }],
      }),
    ],
    iac: [iac],
    forge: { port: forge, repos: [REPO] },
    history,
    hypervisor: createStubHypervisor(),
  });
  const h = makeHarness(
    over.withIac === false
      ? {}
      : {
          iac: {
            provisioning: svc,
            ...(over.sandbox
              ? {
                  sandbox: over.sandbox,
                  sandboxFiles: async () => [{ path: "main.tf", content: "resource {}" }],
                }
              : {}),
          },
        },
  );
  return { h, iac, svc, history };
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

const approve = (h: Harness, p: { id: string; version: number }) =>
  h.gate.approve(operator, "Op", p.id, p.version);

const planBy = (h: Harness, params: Record<string, unknown>, caller = opCaller) =>
  h.gate.planChange(caller, { action: "iac.apply", params });

const WS = { workspace: "main", revision: "rev-2" };

describe("iac.apply plan sandbox check (spec 181)", () => {
  it("adds a sandbox-check after the plan table when a recipe applies and files are given", async () => {
    const seen: string[] = [];
    const sandbox = {
      applies: (family: string) => family === "iac",
      run: async (subject: { name: string; declared: readonly unknown[] }) => {
        seen.push(`${subject.name}:${subject.declared.length}`);
        return [
          { kind: "sandbox-check" as const, ok: true, text: "ok", error: null, truncated: false },
        ];
      },
    };
    const { h } = setup({ sandbox });
    const p = await planBy(h, WS);
    expect(p.previews?.map((x) => x.kind)).toEqual(["iac-plan", "sandbox-check"]);
    expect(seen).toEqual(["main:1"]);
  });
});

describe("iac.apply plan", () => {
  it("makes a plan with an iac target, a table preview and a fingerprint", async () => {
    const { h, iac } = setup();
    const p = await planBy(h, WS);
    expect(isIacTarget(p.target)).toBe(true);
    expect(p.target).toMatchObject({
      kind: "iac",
      workspace: "main",
      revision: "rev-2",
      vmid: null,
    });
    expect(p.destructive).toBe(false);
    expect(p.steps).toHaveLength(1);
    expect(p.fingerprint).toMatchObject({ workspace: "main", revision: "rev-2", targetCounter: 0 });
    expect(p.previews?.[0]).toMatchObject({ kind: "iac-plan", ok: true });
    expect(p.previews?.[0]?.text).toContain("create\tstub_vm.web-a");
    expect(p.expectedResult).toContain("1 to add");
    expect(iac.applied).toEqual([]);
  });

  it("lets an agent plan, and refuses bad input, a checkout behind and an unconfigured family", async () => {
    const a = setup();
    expect((await planBy(a.h, WS, agentCaller)).status).toBe("pending");
    expect(await codeOf(planBy(a.h, {}))).toBe("bad-input");
    expect(await codeOf(planBy(a.h, { workspace: "main" }))).toBe("bad-input");
    a.iac.history = ["rev-1"];
    expect(await codeOf(planBy(a.h, WS))).toBe("iac.behind");
    expect(await codeOf(planBy(setup({ withIac: false }).h, WS))).toBe("unsupported");
  });

  it("refuses a plan with nothing to apply", async () => {
    const { h, iac } = setup();
    iac.pending = [];
    expect(await codeOf(planBy(h, WS))).toBe("precheck-failed");
  });

  it("makes a plan that destroys or replaces destructive, and asks for a reason", async () => {
    const { h, iac } = setup();
    iac.pending = [{ addr: "stub_vm.old", action: "delete" }];
    expect(await codeOf(planBy(h, WS))).toBe("bad-input");
    expect(iac.discarded).toHaveLength(1);
    const p = await planBy(h, { ...WS, reason: "retiring the old VM" });
    expect(p.destructive).toBe(true);
    expect(p.params).toMatchObject({ reason: "retiring the old VM" });
    expect(await codeOf(h.gate.approve(operator, "Op", p.id, p.version, { via: "chat" }))).toBe(
      "bad-input",
    );
  });
});

describe("iac.apply apply", () => {
  it("lets only an operator apply", async () => {
    const { h } = setup();
    const p = await approve(h, await planBy(h, WS, agentCaller));
    expect(await codeOf(h.gate.applyChange(agentCaller, p.id))).toBe("not-operator");
  });

  it("applies the saved plan, logs progress, bumps the counter and records the apply", async () => {
    const { h, iac, svc } = setup();
    const p = await approve(h, await planBy(h, WS));
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]).toMatchObject({ status: "succeeded", taskRef: "iac:main" });
    expect(iac.applied).toHaveLength(1);
    const log = await h.gate.taskLog(p.id);
    expect(log.lines.map((l) => l.text)).toEqual(
      expect.arrayContaining(["start stub_vm.web-a (create)", "complete stub_vm.web-a (create)"]),
    );
    const applies = await svc.listApplies();
    expect(applies).toHaveLength(1);
    expect(applies[0]).toMatchObject({
      outcome: "applied",
      planId: p.id,
      planHash: expect.any(String),
    });
    const events = (await createProvisioningEventSource(svc).list({ limit: 10 })).events;
    expect(events[0]).toMatchObject({ kind: "iac.applied", outcome: "ok" });
  });

  it("marks the proposal provisioned after its apply", async () => {
    const { h, svc, history } = setup();
    const prop = (await svc.propose(operator, { profile: "demo", values: { name: "web-a" } }))
      .proposal;
    history.prs = [
      stubPr({ repo: REPO, number: prop.pr.number, state: "merged", mergeCommitSha: "rev-2" }),
    ];
    const p = await approve(h, await planBy(h, { proposal: prop.id }));
    expect(p.target).toMatchObject({ proposalId: prop.id });
    await h.gate.applyChange(opCaller, p.id);
    expect((await svc.get(prop.id))?.state).toBe("provisioned");
    const kinds = (await createProvisioningEventSource(svc).list({ limit: 10 })).events.map(
      (e) => e.kind,
    );
    expect(kinds.sort()).toEqual(["iac.applied", "vm.proposed"]);
  });

  it("records a failed apply and reports the plan failed", async () => {
    const { h, iac, svc } = setup();
    const p = await approve(h, await planBy(h, WS));
    iac.failApply = "exit-error";
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("failed");
    const [a] = await svc.listApplies();
    expect(a).toMatchObject({ outcome: "failed", errorWord: "exit-error" });
    const events = (await createProvisioningEventSource(svc).list({ limit: 10 })).events;
    expect(events[0]).toMatchObject({ kind: "iac.apply-failed", outcome: "failed" });
  });

  it("refuses with drift when the checkout moved since the plan", async () => {
    const { h, iac } = setup();
    const p = await approve(h, await planBy(h, WS));
    iac.history.push("rev-3");
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("drift");
    expect((await h.gate.getPlan(p.id)).status).toBe("invalid");
    expect(iac.applied).toEqual([]);
  });

  it("records a stale apply as stale and leaves no event", async () => {
    const { h, iac, svc } = setup();
    const p = await approve(h, await planBy(h, WS));
    (iac as StubIac).held.clear();
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("failed");
    const [a] = await svc.listApplies();
    expect(a?.outcome).toBe("stale");
    expect((await createProvisioningEventSource(svc).list({ limit: 10 })).events).toEqual([]);
  });
});
