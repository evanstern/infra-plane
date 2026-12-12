// Spec 076 T010: the `vm.proposal` Inbox kind and the `vm-proposals.read` job.
import type { VmProposalView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import { createVmProposalsReadJob } from "../src/app/provisioning/job.js";
import type { JobContext } from "../src/app/scheduler/jobs.js";
import { ctxOf, pendingPlan } from "./support/inbox-fixtures.js";

const kind = INBOX_KINDS.find((k) => k.id === "vm.proposal");

const proposal = (id: string, state: VmProposalView["state"], over = {}): VmProposalView =>
  ({
    id,
    createdAt: "2026-12-11T10:00:00.000Z",
    updatedAt: "2026-12-11T10:00:00.000Z",
    profile: "demo",
    name: `vm-${id}`.replace("vm-", "web-"),
    values: {},
    file: { path: "vms/x.tf", sha256: "0".repeat(64) },
    pr: {
      repo: "example/iac",
      number: 7,
      url: "https://forge.example.internal/example/iac/pull/7",
      state: state === "open" ? "open" : "merged",
      mergeCommit: state === "open" ? null : "abc",
    },
    speculative: {
      counts: { add: 1, change: 0, destroy: 0, replace: 0 },
      changes: [],
      risky: false,
    },
    state,
    applyPlanId: null,
    createdBy: "operator:x",
    ...over,
  }) as VmProposalView;

const collect = async (vmProposals: VmProposalView[], pendingPlans = ctxOf().pendingPlans) =>
  (await kind?.collect(ctxOf({ vmProposals, pendingPlans }))) ?? [];

describe("vm.proposal", () => {
  it("shows one item per open or merged proposal and nothing for the rest", async () => {
    const items = await collect([
      proposal("a", "open"),
      proposal("b", "merged"),
      proposal("c", "closed"),
      proposal("d", "provisioned"),
      proposal("e", "failed"),
    ]);
    expect(items.map((i) => i.id)).toEqual(["vm.proposal:a", "vm.proposal:b"]);
    for (const i of items) {
      expect(i.kind).toBe("vm.proposal");
      expect(i.group).toBe("this-week");
      expect(i.evidence.length).toBeGreaterThan(0);
    }
  });

  it("offers Review pull request while open and Plan apply once merged", async () => {
    const [open, merged] = await collect([proposal("a", "open"), proposal("b", "merged")]);
    expect(open?.action.label).toBe("Review pull request");
    expect(open?.action.href).toContain("/pull/7");
    expect(merged?.action.label).toBe("Plan apply");
  });

  it("is absorbed by a pending apply plan of its proposal", async () => {
    const plan = pendingPlan("urn:infra-plane:plan:p1", {
      action: "iac.apply",
      target: {
        kind: "iac",
        workspace: "main",
        revision: "abc",
        proposalId: "b",
        name: "web-b",
        vmid: null,
      },
      vmid: null,
    });
    const items = await collect([proposal("a", "merged"), proposal("b", "merged")], [plan]);
    expect(items.map((i) => i.id)).toEqual(["vm.proposal:a"]);
  });

  it("collects nothing without a provisioning service", async () => {
    expect(await kind?.collect(ctxOf())).toEqual([]);
  });
});

describe("the apply plan's own Inbox item", () => {
  it("names the workspace and opens the plan page", async () => {
    const plan = pendingPlan("urn:infra-plane:plan:p1", {
      action: "iac.apply",
      target: { kind: "iac", workspace: "main", revision: "abc", name: "main", vmid: null },
      vmid: null,
    });
    const pp = INBOX_KINDS.find((k) => k.id === "plan.pending");
    const items = (await pp?.collect(ctxOf({ pendingPlans: [plan] }))) ?? [];
    expect(items[0]?.entity).toMatchObject({ kind: "iac-workspace", id: "main" });
  });
});

describe("vm-proposals.read", () => {
  const jobCtx = (): JobContext => {
    const now = new Date("2026-12-12T12:00:00.000Z");
    return {
      now,
      deadline: new Date(now.getTime() + 60_000),
      signal: new AbortController().signal,
      clock: () => now,
      sources: [],
    };
  };

  it("is a read job that refreshes the open proposals and reports the counts", async () => {
    const job = createVmProposalsReadJob({ refresh: async () => ({ checked: 2, changed: 1 }) });
    expect(job.id).toBe("vm-proposals.read");
    expect(job.effect).toBe("read");
    const r = await job.run(jobCtx(), {});
    expect(r).toMatchObject({ outcome: "succeeded", summary: "2 open proposals read, 1 changed" });
  });
});
