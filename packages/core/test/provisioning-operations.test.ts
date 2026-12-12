// Spec 076 T008: vm_preview, list_vm_proposals and vm_propose: tool sets, confirm card preview,
// operator-only, refusals with registry codes, audit with the proposal and pull request.
import {
  diffPayloadSchema,
  type ProvisioningProfile,
  provisioningProfileSchema,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import {
  CHAT_BASE_TOOL_SET,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  OPERATOR_ONLY_OPERATIONS,
  portFeatures,
  resolveToolSet,
} from "../src/app/operations/tool-sets.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createProvisioningService } from "../src/app/provisioning/service.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { agent, operator } from "./support/harness.js";
import { NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { stubForgeChange } from "./support/stub-forge-change.js";
import { createStubHypervisor } from "./support/stub-hypervisor.js";
import { stubIac } from "./support/stub-iac.js";

const REPO = "example/iac";
const CONVERSATION = "urn:infra-plane:conversation:0190c3a0-0000-7000-8000-000000000001";
const profile: ProvisioningProfile = provisioningProfileSchema.parse({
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
  ],
});
const input = { profile: "demo", values: { name: "web-a", cores: 2 } };

const setup = (over: { provisioning?: boolean } = {}) => {
  const store = createMiniStore();
  const iac = stubIac(["main"]);
  const forge = stubForgeChange();
  forge.files.set(`${REPO}@main:templates/vm.tf.tmpl`, 'name = "{{name}}"\ncores = {{cores}}\n');
  forge.files.set(`${REPO}@main:templates/init.yaml.tmpl`, "hostname: {{name}}\n");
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
    ...(over.provisioning === false ? {} : { provisioning }),
  } as unknown as OperationServices;
  const call = (id: string, body: unknown, actor = operator) =>
    invokeOperation(operationRegistry, id, body, {
      services,
      actor,
      surface: "ui",
      via: "assistant",
      conversationId: CONVERSATION,
    });
  const audits = async (): Promise<AuditEntry[]> =>
    (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  const op = (id: string) => {
    const o = operationRegistry.get(id);
    if (!o) throw new Error(`no operation ${id}`);
    return o;
  };
  return { call, audits, op, iac, forge, services, store };
};

describe("registration", () => {
  it("offers the two reads to agent keys and keeps vm_propose operator-only", () => {
    for (const id of ["vm_preview", "list_vm_proposals"]) {
      const o = operationRegistry.get(id);
      expect(o?.effect).toBe("read");
      expect(o?.requires).toEqual({ port: "provisioning", feature: "configured" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).toContain(id);
      expect(CHAT_BASE_TOOL_SET.operations).not.toContain(id);
    }
    expect(operationRegistry.get("vm_propose")?.effect).toBe("record");
    expect(OPERATOR_ONLY_OPERATIONS).toContain("vm_propose");
    expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain("vm_propose");
    expect(INVESTIGATOR_TOOL_SET.operations).not.toContain("vm_propose");
  });

  it("drops the reads when provisioning is not configured", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("vm_preview");
    const on = ids(portFeatures({ hypervisor: hv, provisioning: {} as never }));
    expect(on).toContain("vm_preview");
    expect(on).toContain("list_vm_proposals");
  });
});

describe("vm_preview", () => {
  it("returns the file, the cloud-init and the speculative plan to an agent", async () => {
    const t = setup();
    const r = await t.call("vm_preview", input, agent);
    if (r.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
    const v = r.value as {
      file: { path: string };
      speculative: { state: string };
      cloudInit: unknown;
    };
    expect(v.file.path).toBe("vms/web-a.tf");
    expect(v.speculative.state).toBe("planned");
    expect(v.cloudInit).not.toBeNull();
    expect(t.forge.opened).toEqual([]);
  });

  it("refuses a bad field with the registry code and says so", async () => {
    const t = setup();
    const r = await t.call("vm_preview", { ...input, values: { name: "web-a", cores: 99 } }, agent);
    expect(r).toMatchObject({ kind: "refused", code: "vm.field_invalid" });
    const none = await setup({ provisioning: false }).call("vm_preview", input, agent);
    expect(none).toMatchObject({ kind: "refused", code: "unsupported" });
  });
});

describe("vm_propose", () => {
  const body = { ...input, conversationId: CONVERSATION };

  it("previews the new file as a diff with the plan and the cloud-init, and needs no reason", async () => {
    const t = setup();
    const p = await t.op("vm_propose").preview?.({ services: t.services, actor: operator }, body);
    expect(p?.reasonRequired).toBe(false);
    expect(p?.records).toEqual([
      { kind: "pull-request", id: "demo#new", label: "Add VM web-a", state: "draft" },
    ]);
    expect(diffPayloadSchema.safeParse(p?.diff).success).toBe(true);
    expect(p?.note).toContain("1 to add");
    expect(p?.note).toContain("create stub_vm.web-a");
    expect(p?.note).toContain("Cloud-init preview");
    expect(p?.summary).toContain("vms/web-a.tf");
  });

  it("asks for a reason when the plan changes something outside the new file", async () => {
    const t = setup();
    t.iac.extra = [{ addr: "stub_vm.old", action: "delete" }];
    const p = await t.op("vm_propose").preview?.({ services: t.services, actor: operator }, body);
    expect(p?.reasonRequired).toBe(true);
    expect(p?.note).toContain("outside the new file");
    expect(p?.note).toContain("delete stub_vm.old");
  });

  it("refuses to preview a failed plan, naming the word", async () => {
    const t = setup();
    t.iac.failSpeculative = "exit-error";
    await expect(
      t.op("vm_propose").preview?.({ services: t.services, actor: operator }, body),
    ).rejects.toMatchObject({
      code: "iac.plan_failed",
      message: expect.stringContaining("exit-error"),
    });
  });

  it("opens the draft pull request as an operator and audits the conversation, proposal and URL", async () => {
    const t = setup();
    const r = await t.call("vm_propose", body);
    if (r.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
    expect(r.value).toMatchObject({ conversationId: CONVERSATION, name: "web-a", number: 41 });
    expect(t.forge.opened).toHaveLength(1);
    expect(t.forge.opened[0]?.draft).toBe(true);
    const entry = (await t.audits()).find(
      (e) => e.tool === "vm_propose" && e.outcome === "succeeded",
    );
    expect(JSON.stringify(entry)).toContain(CONVERSATION);
    expect(JSON.stringify(entry)).toContain("/pull/41");
  });

  it("is refused for an agent and opens nothing", async () => {
    const t = setup();
    const r = await t.call("vm_propose", body, agent);
    expect(r).toMatchObject({ kind: "refused", code: "forbidden" });
    expect(t.forge.opened).toEqual([]);
  });

  it("refuses a taken name with vm.name_taken", async () => {
    const t = setup();
    await t.call("vm_propose", body);
    const again = await t.call("vm_propose", body);
    expect(again).toMatchObject({ kind: "refused", code: "vm.name_taken" });
  });
});

describe("list_vm_proposals", () => {
  it("lists proposals, newest first, filtered by state", async () => {
    const t = setup();
    await t.call("vm_propose", { ...input, conversationId: CONVERSATION });
    const all = await t.call("list_vm_proposals", {}, agent);
    if (all.kind !== "ok") throw new Error("expected ok");
    expect((all.value as { proposals: { name: string }[] }).proposals.map((p) => p.name)).toEqual([
      "web-a",
    ]);
    const merged = await t.call("list_vm_proposals", { state: "merged" }, agent);
    if (merged.kind !== "ok") throw new Error("expected ok");
    expect((merged.value as { proposals: unknown[] }).proposals).toEqual([]);
  });
});
