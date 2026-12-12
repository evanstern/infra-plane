// Spec 076 T007: the provisioning service: profile views, the preview, proposals as draft pull
// requests, the pull request refresh, the apply basis and the `vm-proposal` / `iac-apply` records.
import { type ProvisioningProfile, provisioningProfileSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { ProvisioningError } from "../src/app/provisioning/render.js";
import {
  createProvisioningService,
  type ProvisioningService,
} from "../src/app/provisioning/service.js";
import type { ForgePullRequest } from "../src/ports/forge-history.js";
import { operator } from "./support/harness.js";
import { createMiniStore, type MiniStore } from "./support/mini-store.js";
import { createStubForge, type StubForge, pr as stubPr } from "./support/stub-forge.js";
import { type StubForgeChange, stubForgeChange } from "./support/stub-forge-change.js";
import { createStubHypervisor, type StubHypervisor } from "./support/stub-hypervisor.js";
import { type StubIac, stubIac } from "./support/stub-iac.js";

const REPO = "example/iac";
const TEMPLATE = 'resource "stub_vm" "{{name}}" {\n  cores = {{cores}}\n  node = "{{node}}"\n}\n';
const INIT = "hostname: {{name}}\nroot_password: {{secret:VM_ROOT_PASSWORD}}\n";

const profile = (over: Partial<ProvisioningProfile> = {}): ProvisioningProfile =>
  provisioningProfileSchema.parse({
    id: "demo",
    label: "Demo VM",
    workspace: "main",
    repo: REPO,
    path: "vms/{name}.tf",
    template: "templates/vm.tf.tmpl",
    cloudInit: "templates/init.yaml.tmpl",
    fields: [
      { name: "name", type: "string" },
      { name: "cores", type: "int", min: 1, max: 8, default: 2 },
      { name: "node", type: "enum", enum: { source: "hv:nodes" } },
      { name: "template", type: "enum", required: false, enum: { source: "hv:templates" } },
    ],
    ...over,
  });

interface Rig {
  svc: ProvisioningService;
  store: MiniStore;
  iac: StubIac;
  forge: StubForgeChange;
  history: StubForge;
  hv: StubHypervisor;
  now: { t: Date };
}

const setup = (over: { profiles?: ProvisioningProfile[]; noForge?: boolean } = {}): Rig => {
  const store = createMiniStore();
  const iac = stubIac(["main"]);
  const forge = stubForgeChange();
  forge.files.set(`${REPO}@main:templates/vm.tf.tmpl`, TEMPLATE);
  forge.files.set(`${REPO}@main:templates/init.yaml.tmpl`, INIT);
  const history = createStubForge({});
  const hv = createStubHypervisor();
  hv.caps = { ...hv.caps, templates: true };
  hv.nodeList = [
    { id: "n1", name: "node-a", status: "online" },
    { id: "n2", name: "node-b", status: "online" },
  ];
  hv.templateList = [{ node: "node-a", vmid: 9000, name: "tmpl-base", clones: [101] }];
  const now = { t: new Date("2026-12-12T10:00:00.000Z") };
  const svc = createProvisioningService({
    store,
    clock: () => now.t,
    profiles: over.profiles ?? [profile()],
    iac: [iac],
    ...(over.noForge ? {} : { forge: { port: forge, repos: [REPO] } }),
    history,
    hypervisor: hv,
  });
  return { svc, store, iac, forge, history, hv, now };
};

const values = { name: "web-a", cores: 2, node: "node-a" };

const refusal = async (p: Promise<unknown>): Promise<ProvisioningError> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ProvisioningError);
    return e as ProvisioningError;
  }
  throw new Error("expected a refusal");
};

const mergedPr = (n: number, over: Partial<ForgePullRequest> = {}): ForgePullRequest =>
  stubPr({ repo: REPO, number: n, state: "merged", mergeCommitSha: "rev-2", ...over });

describe("profiles", () => {
  it("resolves enum options from the hypervisor and says when a template is missing", async () => {
    const r = setup();
    const [p] = (await r.svc.profiles()).profiles;
    expect(p?.available).toBe(true);
    const node = p?.fields.find((f) => f.field.name === "node");
    expect(node?.options).toEqual(["node-a", "node-b"]);
    expect(p?.fields.find((f) => f.field.name === "template")?.options).toEqual(["tmpl-base"]);
    expect(p?.hasCloudInit).toBe(true);
    r.forge.files.delete(`${REPO}@main:templates/vm.tf.tmpl`);
    r.now.t = new Date(r.now.t.getTime() + 120_000);
    const [q] = (await r.svc.profiles()).profiles;
    expect(q?.available).toBe(false);
    expect(q?.unavailableReason).toContain("templates/vm.tf.tmpl");
  });

  it("is unavailable when the runner cannot plan, the forge is absent or the workspace is unknown", async () => {
    const a = setup();
    a.iac.caps.plan = false;
    expect((await a.svc.profiles()).profiles[0]?.unavailableReason).toMatch(/plan/);
    const b = setup({ noForge: true });
    expect((await b.svc.profiles()).profiles[0]?.available).toBe(false);
    const c = setup({ profiles: [profile({ workspace: "nowhere" })] });
    expect((await c.svc.profiles()).profiles[0]?.unavailableReason).toMatch(/nowhere/);
  });

  it("leaves an hv enum without options when the hypervisor cannot list them", async () => {
    const r = setup();
    r.hv.caps = { ...r.hv.caps, templates: false };
    const [p] = (await r.svc.profiles()).profiles;
    expect(p?.fields.find((f) => f.field.name === "template")?.options).toBeNull();
  });
});

describe("preview", () => {
  it("renders the file and the cloud-init, plans a copy with the overlay and shows 1 to add", async () => {
    const r = setup({ profiles: [profile({ workspacePath: "infra" })] });
    const v = await r.svc.preview("demo", values);
    expect(v.name).toBe("web-a");
    expect(v.file.path).toBe("infra/vms/web-a.tf");
    expect(v.file.content).toContain('resource "stub_vm" "web-a"');
    expect(v.file.content).toContain("cores = 2");
    expect(v.cloudInit?.content).toBe(
      'hostname: "web-a"\nroot_password: {{secret:VM_ROOT_PASSWORD}}\n',
    );
    // The plan sees the file at its workspace-relative path.
    expect(r.iac.overlays[0]?.map((f) => f.path)).toEqual(["vms/web-a.tf"]);
    expect(v.speculative).toMatchObject({ state: "planned" });
    if (v.speculative.state === "planned") {
      expect(v.speculative.summary.counts.add).toBe(1);
      expect(v.speculative.summary.risky).toBe(false);
    }
    expect(v.outside).toEqual([]);
  });

  it("lists changes outside the new file", async () => {
    const r = setup();
    r.iac.extra = [{ addr: "stub_vm.old", action: "update" }];
    const v = await r.svc.preview("demo", values);
    expect(v.outside).toEqual([{ addr: "stub_vm.old", action: "update" }]);
  });

  it("returns a failed plan as a result with the tool's error word", async () => {
    const r = setup();
    r.iac.failSpeculative = "locked";
    const v = await r.svc.preview("demo", values);
    expect(v.speculative).toEqual({ state: "failed", errorWord: "locked" });
  });

  it("refuses a bad field, an unknown profile and a missing template", async () => {
    const r = setup();
    const bad = await refusal(r.svc.preview("demo", { ...values, cores: 99 }));
    expect([bad.code, bad.field]).toEqual(["vm.field_invalid", "cores"]);
    const unknown = await refusal(r.svc.preview("nope", values));
    expect(unknown.code).toBe("vm.field_invalid");
    r.forge.files.delete(`${REPO}@main:templates/vm.tf.tmpl`);
    const missing = await refusal(r.svc.preview("demo", values));
    expect(missing.code).toBe("vm.template_missing");
    expect(missing.message).toContain("templates/vm.tf.tmpl");
  });

  it("refuses a name a VM already uses, before anything is rendered", async () => {
    const r = setup();
    const e = await refusal(r.svc.preview("demo", { ...values, name: "web" }));
    expect(e.code).toBe("vm.name_taken");
    expect(r.iac.overlays).toEqual([]);
  });

  it("caches the template read for a minute", async () => {
    const r = setup();
    let reads = 0;
    const orig = r.forge.readFile.bind(r.forge);
    r.forge.readFile = async (req, d) => {
      reads += 1;
      return orig(req, d);
    };
    await r.svc.preview("demo", values);
    await r.svc.preview("demo", { ...values, name: "web-b" });
    expect(reads).toBe(2); // the template and the cloud-init, once each
    r.now.t = new Date(r.now.t.getTime() + 61_000);
    await r.svc.preview("demo", { ...values, name: "web-c" });
    expect(reads).toBe(4);
  });

  it("says the runner cannot plan when it has no plan capability", async () => {
    const r = setup();
    r.iac.caps.plan = false;
    const e = await refusal(r.svc.preview("demo", values));
    expect(e.code).toBe("iac.apply_unsupported");
  });
});

describe("propose", () => {
  it("opens a draft pull request with the plan summary and stores an open proposal", async () => {
    const r = setup();
    const out = await r.svc.propose(operator, { profile: "demo", values });
    expect(r.forge.opened).toHaveLength(1);
    const req = r.forge.opened[0];
    expect(req).toMatchObject({ repo: REPO, base: "main", draft: true });
    expect(req?.files).toEqual([{ path: "vms/web-a.tf", content: out.preview.file.content }]);
    expect(req?.body).toContain("1 to add, 0 to change, 0 to destroy");
    expect(req?.body).toContain("create stub_vm.web-a");
    expect(req?.title).toContain("web-a");
    expect(req?.branch).toMatch(/^infra-plane\/vm-web-a-[0-9a-f]{10}$/);
    const p = out.proposal;
    expect(p.state).toBe("open");
    expect(p.pr).toMatchObject({ repo: REPO, state: "open", mergeCommit: null });
    expect(p.pr.url).toMatch(/^https:\/\//);
    expect(p.file).toEqual({ path: "vms/web-a.tf", sha256: out.preview.file.sha256 });
    expect(p.values).toEqual(values);
    expect(p.id).toMatch(/^urn:infra-plane:vm-proposal:/);
    expect((await r.svc.list()).map((x) => x.id)).toEqual([p.id]);
    expect((await r.svc.get(p.id))?.name).toBe("web-a");
  });

  it("refuses a second proposal for the same name", async () => {
    const r = setup();
    await r.svc.propose(operator, { profile: "demo", values });
    const e = await refusal(r.svc.propose(operator, { profile: "demo", values }));
    expect(e.code).toBe("vm.name_taken");
    expect(r.forge.opened).toHaveLength(1);
  });

  it("blocks opening on a failed plan and names the error word", async () => {
    const r = setup();
    r.iac.failSpeculative = "exit-error";
    const e = await refusal(r.svc.propose(operator, { profile: "demo", values }));
    expect(e.code).toBe("iac.plan_failed");
    expect(e.message).toContain("exit-error");
    expect(r.forge.opened).toEqual([]);
  });

  it("refuses a repository outside the configured list and an agent", async () => {
    const r = setup({ profiles: [profile({ repo: "example/other" })] });
    r.forge.files.set("example/other@main:templates/vm.tf.tmpl", TEMPLATE);
    r.forge.files.set("example/other@main:templates/init.yaml.tmpl", INIT);
    await expect(r.svc.propose(operator, { profile: "demo", values })).rejects.toThrow(/repositor/);
    const ok = setup();
    await expect(
      ok.svc.propose({ kind: "agent", keyId: "k" }, { profile: "demo", values }),
    ).rejects.toThrow(/operator/);
  });

  it("keeps a closed proposal's name free again", async () => {
    const r = setup();
    const { proposal } = await r.svc.propose(operator, { profile: "demo", values });
    r.history.prs = [
      stubPr({ repo: REPO, number: proposal.pr.number, state: "closed", mergeCommitSha: null }),
    ];
    await r.svc.refresh();
    expect((await r.svc.get(proposal.id))?.state).toBe("closed");
    r.forge.opened.length = 0;
    const again = await r.svc.propose(operator, { profile: "demo", values });
    expect(again.proposal.state).toBe("open");
  });
});

describe("refresh", () => {
  it("moves a proposal to merged with its merge commit, or to closed", async () => {
    const r = setup();
    const a = (await r.svc.propose(operator, { profile: "demo", values })).proposal;
    const b = (
      await r.svc.propose(operator, { profile: "demo", values: { ...values, name: "web-b" } })
    ).proposal;
    r.history.prs = [
      mergedPr(a.pr.number),
      stubPr({ repo: REPO, number: b.pr.number, state: "closed", mergeCommitSha: null }),
    ];
    const out = await r.svc.refresh();
    expect(out).toEqual({ checked: 2, changed: 2 });
    expect(await r.svc.get(a.id)).toMatchObject({
      state: "merged",
      pr: { state: "merged", mergeCommit: "rev-2" },
    });
    expect((await r.svc.get(b.id))?.state).toBe("closed");
    expect(await r.svc.refresh()).toEqual({ checked: 0, changed: 0 });
  });

  it("leaves states alone when the forge fails or does not know the pull request", async () => {
    const r = setup();
    const a = (await r.svc.propose(operator, { profile: "demo", values })).proposal;
    r.history.fail = "rate-limit";
    expect((await r.svc.refresh()).changed).toBe(0);
    r.history.fail = "none";
    r.history.prs = [];
    expect((await r.svc.refresh()).changed).toBe(0);
    expect((await r.svc.get(a.id))?.state).toBe("open");
  });
});

describe("applyBasis", () => {
  const merged = async (r: Rig) => {
    const p = (await r.svc.propose(operator, { profile: "demo", values })).proposal;
    r.history.prs = [mergedPr(p.pr.number)];
    r.iac.history = ["rev-1", "rev-2"];
    r.iac.pending = [{ addr: "stub_vm.web-a", action: "create" }];
    return p;
  };

  it("plans the workspace at the merge revision and returns the saved plan", async () => {
    const r = setup();
    const p = await merged(r);
    const b = await r.svc.applyBasis({ proposal: p.id }, new Date(r.now.t.getTime() + 60_000));
    expect(b).toMatchObject({ workspace: "main", targetRevision: "rev-2", head: "rev-2" });
    expect(b.summary.counts.add).toBe(1);
    expect(b.proposal?.id).toBe(p.id);
    expect(b.handle.workspace).toBe("main");
    expect((await r.svc.get(p.id))?.state).toBe("merged");
  });

  it("takes a workspace and a revision without a proposal", async () => {
    const r = setup();
    r.iac.history = ["rev-1", "rev-2"];
    r.iac.pending = [{ addr: "stub_vm.x", action: "create" }];
    const b = await r.svc.applyBasis(
      { workspace: "main", revision: "rev-2" },
      new Date(Date.now() + 60_000),
    );
    expect(b.proposal).toBeNull();
    expect(b.targetRevision).toBe("rev-2");
  });

  it("refuses behind, naming both revisions and the page section", async () => {
    const r = setup();
    const p = await merged(r);
    r.iac.history = ["rev-1"];
    const e = await refusal(r.svc.applyBasis({ proposal: p.id }, new Date(Date.now() + 60_000)));
    expect(e.code).toBe("iac.behind");
    expect(e.message).toContain("rev-1");
    expect(e.message).toContain("rev-2");
    expect(e.message).toContain("docs/iac-runners.md");
  });

  it("refuses a proposal whose pull request is not merged, and a closed one", async () => {
    const r = setup();
    const p = (await r.svc.propose(operator, { profile: "demo", values })).proposal;
    r.history.prs = [
      stubPr({ repo: REPO, number: p.pr.number, state: "open", mergeCommitSha: null }),
    ];
    await expect(
      r.svc.applyBasis({ proposal: p.id }, new Date(Date.now() + 60_000)),
    ).rejects.toThrow(/merged/);
    r.history.prs = [
      stubPr({ repo: REPO, number: p.pr.number, state: "closed", mergeCommitSha: null }),
    ];
    await expect(
      r.svc.applyBasis({ proposal: p.id }, new Date(Date.now() + 60_000)),
    ).rejects.toThrow(/closed/);
    await expect(
      r.svc.applyBasis({ proposal: "urn:infra-plane:vm-proposal:none" }, new Date()),
    ).rejects.toThrow(/proposal/);
  });

  it("refuses a runner that cannot apply or name revisions, a plan that fails and an empty plan", async () => {
    const r = setup();
    const p = await merged(r);
    const dl = new Date(Date.now() + 60_000);
    r.iac.caps.apply = false;
    expect((await refusal(r.svc.applyBasis({ proposal: p.id }, dl))).code).toBe(
      "iac.apply_unsupported",
    );
    r.iac.caps.apply = true;
    r.iac.checkout = false;
    expect((await refusal(r.svc.applyBasis({ proposal: p.id }, dl))).code).toBe(
      "iac.apply_unsupported",
    );
    r.iac.checkout = true;
    r.iac.failPlan = "locked";
    const failed = await refusal(r.svc.applyBasis({ proposal: p.id }, dl));
    expect(failed.code).toBe("iac.plan_failed");
    expect(failed.message).toContain("locked");
    r.iac.failPlan = null;
    r.iac.pending = [];
    await expect(r.svc.applyBasis({ proposal: p.id }, dl)).rejects.toThrow(/nothing to apply/);
    expect(r.iac.discarded.length).toBeGreaterThan(0);
  });
});

describe("recordApply", () => {
  const base = {
    planId: "urn:infra-plane:plan:1",
    workspace: "main",
    revision: "rev-2",
    planHash: "h".repeat(64),
  };
  const result = {
    state: "applied" as const,
    counts: { add: 1, change: 0, destroy: 0, replace: 0 },
    addresses: [{ addr: "stub_vm.web-a", action: "create" as const }],
    durationMs: 12,
  };

  it("stores an iac-apply record and closes the proposal as provisioned", async () => {
    const r = setup();
    const p = (await r.svc.propose(operator, { profile: "demo", values })).proposal;
    const rec = await r.svc.recordApply({ ...base, proposalId: p.id, result });
    expect(rec).toMatchObject({
      outcome: "applied",
      workspace: "main",
      revision: "rev-2",
      errorWord: null,
      proposalId: p.id,
      durationMs: 12,
    });
    expect(rec.addresses).toEqual(result.addresses);
    expect(await r.svc.get(p.id)).toMatchObject({ state: "provisioned", applyPlanId: base.planId });
    expect((await r.svc.listApplies()).map((a) => a.id)).toEqual([rec.id]);
  });

  it("marks a failed apply, and leaves the proposal as it was for a stale plan", async () => {
    const r = setup();
    const p = (await r.svc.propose(operator, { profile: "demo", values })).proposal;
    const failed = await r.svc.recordApply({
      ...base,
      proposalId: p.id,
      result: {
        state: "failed",
        errorWord: "exit-error",
        counts: result.counts,
        addresses: [],
        durationMs: 1,
      },
    });
    expect(failed).toMatchObject({ outcome: "failed", errorWord: "exit-error" });
    expect((await r.svc.get(p.id))?.state).toBe("failed");
    const stale = await r.svc.recordApply({
      ...base,
      proposalId: p.id,
      result: {
        state: "failed",
        errorWord: "stale",
        counts: result.counts,
        addresses: [],
        durationMs: 1,
      },
    });
    expect(stale.outcome).toBe("stale");
    expect((await r.svc.get(p.id))?.state).toBe("failed");
  });

  it("records an apply with no proposal", async () => {
    const r = setup();
    const rec = await r.svc.recordApply({ ...base, proposalId: null, result });
    expect(rec.proposalId).toBeNull();
  });
});
