// Spec 076 T011: the confirmation an operator's "Open draft PR" press prepares. It lives on a
// conversation answer so the existing confirm, cancel and settled-link flow (spec 040) settles it.
import { type ProvisioningProfile, provisioningProfileSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createVmProposer } from "../src/app/provisioning/proposer.js";
import { createProvisioningService } from "../src/app/provisioning/service.js";
import { createQaConfirmations } from "../src/app/qa-confirmations.js";
import { getAnswerRecord } from "../src/app/qa-records.js";
import { agent, operator } from "./support/harness.js";
import { NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { stubForgeChange } from "./support/stub-forge-change.js";
import { createStubHypervisor } from "./support/stub-hypervisor.js";
import { stubIac } from "./support/stub-iac.js";

const REPO = "example/iac";
const profile: ProvisioningProfile = provisioningProfileSchema.parse({
  id: "demo",
  label: "Demo VM",
  workspace: "main",
  repo: REPO,
  path: "vms/{name}.tf",
  template: "templates/vm.tf.tmpl",
  fields: [
    { name: "name", type: "string" },
    { name: "cores", type: "int", min: 1, max: 8, default: 2 },
  ],
});
const input = { profile: "demo", values: { name: "web-a", cores: 2 } };

const setup = () => {
  const store = createMiniStore();
  const iac = stubIac(["main"]);
  const forge = stubForgeChange();
  forge.files.set(`${REPO}@main:templates/vm.tf.tmpl`, 'name = "{{name}}"\ncores = {{cores}}\n');
  const clock = () => NOW;
  const provisioning = createProvisioningService({
    store,
    clock,
    profiles: [profile],
    iac: [iac],
    forge: { port: forge, repos: [REPO] },
    hypervisor: createStubHypervisor(),
  });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    provisioning,
  } as unknown as OperationServices;
  const proposer = createVmProposer({
    store,
    registry: operationRegistry,
    services: () => services,
    clock,
  });
  const confirmations = createQaConfirmations({
    store,
    registry: operationRegistry,
    services: () => services,
    clock,
  });
  return { store, proposer, confirmations, provisioning, forge };
};

describe("createVmProposer", () => {
  it("puts one pending confirmation with the diff and the plan on a new conversation answer", async () => {
    const { proposer, store, forge } = await setup();
    const out = await proposer.propose(operator, input);
    expect(out.confirmation.state).toBe("pending");
    expect(out.confirmation.operation).toBe("vm_propose");
    expect(out.confirmation.diff?.lines.some((l) => l.text.includes("web-a"))).toBe(true);
    expect(out.confirmation.note).toContain("1 to add");
    const answer = await getAnswerRecord(store, out.answerId);
    expect(answer?.confirmation?.id).toBe(out.confirmation.id);
    expect(answer?.state).toBe("answered");
    // Nothing is written until the operator confirms.
    expect(forge.opened).toEqual([]);
  });

  it("is settled by the existing confirm flow: a draft pull request opens and the proposal is recorded", async () => {
    const { proposer, confirmations, provisioning, forge } = await setup();
    const out = await proposer.propose(operator, input);
    const settled = await confirmations.confirm(operator, out.answerId, out.confirmation.id);
    expect(settled.state).toBe("confirmed");
    expect(settled.link?.href).toMatch(/\/pull\/\d+$/);
    expect(forge.opened).toHaveLength(1);
    expect(forge.opened[0]?.draft).toBe(true);
    const list = await provisioning.list();
    expect(list.map((p) => [p.name, p.state])).toEqual([["web-a", "open"]]);
  });

  it("refuses an agent, an unknown profile and a bad value, writing nothing", async () => {
    const { proposer, store } = await setup();
    await expect(proposer.propose(agent, input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(proposer.propose(operator, { ...input, profile: "nope" })).rejects.toMatchObject({
      code: "bad-input",
    });
    await expect(
      proposer.propose(operator, { ...input, values: { name: "web-a", cores: 99 } }),
    ).rejects.toMatchObject({ code: "bad-input" });
    expect((await store.query("answer", {}, { limit: 10 })).items).toEqual([]);
  });
});
