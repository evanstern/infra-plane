// Spec 076 T011: the provisioning wiring. The demo (IP_IAC=fake) is a profile whose template is
// seeded in the demo forge, a fake IaC runner whose apply adds a VM to the shared fake hypervisor,
// and a demo control that merges a fake pull request. Nothing real is contacted.

import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { startProvisioningControl } from "../src/provisioning-control.js";
import { buildProvisioningWiring, DEMO_PROFILE_ID } from "../src/provisioning-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const clock = () => new Date();

const setup = () => {
  const config = loadConfig({ ...base, IP_IAC: "fake" });
  const hypervisor = createFakeHypervisor();
  const wiring = buildProvisioningWiring(config, {
    store: createMemoryStore(),
    clock,
    hypervisor,
  });
  if (!wiring) throw new Error("expected a wiring");
  return { wiring, hypervisor };
};

const values = {
  name: "demo-new",
  node: "node-a",
  template: "demo-template",
  cores: 2,
  memory: 2048,
};

describe("provisioning wiring", () => {
  it("builds nothing without profiles", () => {
    const hypervisor = createFakeHypervisor();
    expect(
      buildProvisioningWiring(loadConfig(base), { store: createMemoryStore(), clock, hypervisor }),
    ).toBeNull();
    const file = loadConfig({ ...base, IP_IAC_FILE: "/etc/iac.json" }, () =>
      JSON.stringify({ workspaces: [{ id: "demo", adapter: "fake" }] }),
    );
    expect(
      buildProvisioningWiring(file, { store: createMemoryStore(), clock, hypervisor }),
    ).toBeNull();
  });

  it("the demo profile is available, with its template seeded and the pickers filled", async () => {
    const { wiring } = setup();
    const { profiles } = await wiring.service.profiles();
    expect(profiles.map((p) => p.id)).toEqual([DEMO_PROFILE_ID]);
    const p = profiles[0];
    expect(p?.available).toBe(true);
    expect(p?.hasCloudInit).toBe(true);
    const options = (name: string) => p?.fields.find((f) => f.field.name === name)?.options;
    expect(options("node")).toEqual(["node-a", "node-b"]);
    expect(options("template")).toContain("demo-template");
    expect(wiring.job.id).toBe("vm-proposals.read");
  });

  it("previews one resource to add, with the cloud-init as a reference only", async () => {
    const { wiring } = setup();
    const p = await wiring.service.preview(DEMO_PROFILE_ID, values);
    expect(p.speculative).toMatchObject({ state: "planned", summary: { counts: { add: 1 } } });
    expect(p.file.content).toContain('"demo-new"');
    expect(p.cloudInit?.content).toContain("{{secret:");
    expect(p.outside).toEqual([]);
  });

  it("propose, merge, plan and apply puts the VM in the fake hypervisor and provisions the proposal", async () => {
    const { wiring, hypervisor } = setup();
    const { proposal } = await wiring.service.propose(operator, {
      profile: DEMO_PROFILE_ID,
      values,
    });
    expect(proposal.state).toBe("open");
    expect(proposal.pr.url).toMatch(/\/pull\/\d+$/);
    await expect(
      wiring.service.applyBasis({ proposal: proposal.id }, new Date(Date.now() + 5000)),
    ).rejects.toMatchObject({ code: "precheck-failed" });

    const merged = wiring.demo?.merge(proposal.pr.number);
    expect(merged?.revision).toBeTruthy();
    await wiring.service.refresh();
    const after = await wiring.service.get(proposal.id);
    expect(after).toMatchObject({ state: "merged", pr: { state: "merged" } });

    const deadline = new Date(Date.now() + 5000);
    const basis = await wiring.service.applyBasis({ proposal: proposal.id }, deadline);
    expect(basis.summary.counts.add).toBe(1);
    const result = await wiring.service.applySavedPlan(basis.workspace, basis.handle, deadline);
    expect(result.state).toBe("applied");
    const vms = await hypervisor.listVms();
    const vm = vms.find((v) => v.name === "demo-new");
    expect(vm?.ref).toMatchObject({ node: "node-a" });
  });

  it("closing the fake pull request closes the proposal", async () => {
    const { wiring } = setup();
    const { proposal } = await wiring.service.propose(operator, {
      profile: DEMO_PROFILE_ID,
      values: { ...values, name: "demo-closed" },
    });
    wiring.demo?.close(proposal.pr.number);
    await wiring.service.refresh();
    expect((await wiring.service.get(proposal.id))?.state).toBe("closed");
  });

  it("a file's profile uses the configured change repositories and the file's workspace", async () => {
    const config = loadConfig(
      {
        ...base,
        IP_IAC_FILE: "/etc/iac.json",
        IP_CHANGE_REPOS: "example/infra",
        IP_GITHUB_TOKEN: "gh-token-for-tests",
      },
      () =>
        JSON.stringify({
          workspaces: [{ id: "demo", adapter: "fake" }],
          profiles: [
            {
              id: "p1",
              label: "P1",
              workspace: "demo",
              repo: "example/infra",
              path: "vms/{name}.tf",
              template: "templates/vm.tf.tmpl",
              fields: [{ name: "name", type: "string" }],
            },
          ],
        }),
    );
    const wiring = buildProvisioningWiring(config, {
      store: createMemoryStore(),
      clock,
      hypervisor: createFakeHypervisor(),
    });
    expect(wiring?.demo).toBeNull();
    expect(wiring?.runners.map((r) => r.describe().workspaces.map((w) => w.id))).toEqual([
      ["demo"],
    ]);
    // The profile exists but its template cannot be read (the forge is not contacted in a test).
    expect(await wiring?.service.configured()).toBe(true);
  });
});

describe("the demo control", () => {
  it("merges and closes a pull request over HTTP", async () => {
    const { wiring } = setup();
    const { proposal } = await wiring.service.propose(operator, {
      profile: DEMO_PROFILE_ID,
      values: { ...values, name: "demo-ctl" },
    });
    if (!wiring.demo) throw new Error("expected a demo");
    const control = await startProvisioningControl(wiring.demo, 0);
    try {
      const url = `http://127.0.0.1:${control.port}`;
      expect((await fetch(`${url}/pulls/999/merge`, { method: "POST" })).status).toBe(404);
      const res = await fetch(`${url}/pulls/${proposal.pr.number}/merge`, { method: "POST" });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ number: proposal.pr.number });
      await wiring.service.refresh();
      expect((await wiring.service.get(proposal.id))?.state).toBe("merged");
    } finally {
      await control.close();
    }
  });
});
