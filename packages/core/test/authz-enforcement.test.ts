import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import {
  type Actor,
  type ApprovalRecord,
  createAuthorizationService,
  createFakeAuthorization,
  createLegacyAuthorization,
  createParentage,
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "../src/index.js";
import { roleRule } from "./support/authz-rule.js";
import { makeHarness, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";

const person = (subject: string): Actor => ({
  kind: "operator",
  subject,
  issuer: "https://idp.test",
});
const ALICE = person("alice");
const BOB = person("bob");

const setup = async (opts: { legacy?: boolean } = {}) => {
  const store = createMiniStore();
  const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
  const authz = createAuthorizationService({
    store,
    port: opts.legacy ? createLegacyAuthorization() : createFakeAuthorization(roleRule),
    audit,
    parentage: createParentage({
      vms: () => [
        { vmid: 101, node: "node-a" },
        { vmid: 102, node: "node-b" },
      ],
    }),
  });
  const h = makeHarness({ store, audit, authz });
  return { h, authz };
};

const bind = (
  authz: Awaited<ReturnType<typeof setup>>["authz"],
  id: string,
  role: "owner" | "operator" | "viewer",
  scope: "all" | string[],
) => authz.addBinding("test", { principal: { kind: "user", id }, role, scope });

describe("the gate asks the authorization service", () => {
  it("a viewer cannot propose; an operator proposes only in scope", async () => {
    const { h, authz } = await setup();
    await bind(authz, "alice", "viewer", "all");
    await bind(authz, "bob", "operator", ["node:node-a"]);
    await expect(
      h.gate.planChange({ actor: ALICE, surface: "ui" }, { action: "vm.reboot", vmid: 101 }),
    ).rejects.toMatchObject({ code: "authz.denied" });
    const ok = await h.gate.planChange(
      { actor: BOB, surface: "ui" },
      { action: "vm.reboot", vmid: 101 },
    );
    expect(ok.status).toBe("pending");
    await expect(
      h.gate.planChange({ actor: BOB, surface: "ui" }, { action: "vm.reboot", vmid: 102 }),
    ).rejects.toMatchObject({ code: "authz.denied" });
  });

  it("approve and apply are scoped; a non-destructive plan can be self-approved", async () => {
    const { h, authz } = await setup();
    await bind(authz, "bob", "operator", ["node:node-a"]);
    await bind(authz, "alice", "owner", "all");
    const plan = await h.gate.planChange(
      { actor: BOB, surface: "ui" },
      { action: "vm.reboot", vmid: 101 },
    );
    const approved = await h.gate.approve(BOB, "Bob", plan.id, plan.version);
    expect(approved.status).toBe("approved");
    const other = await h.gate.planChange(
      { actor: ALICE, surface: "ui" },
      { action: "vm.reboot", vmid: 102 },
    );
    await expect(h.gate.approve(BOB, "Bob", other.id, other.version)).rejects.toMatchObject({
      code: "authz.denied",
    });
    await expect(h.gate.applyChange({ actor: BOB, surface: "ui" }, other.id)).rejects.toMatchObject(
      {
        code: "authz.denied",
      },
    );
  });

  it("the proposer of a destructive plan cannot approve it; another operator can", async () => {
    const { h, authz } = await setup();
    await bind(authz, "bob", "operator", "all");
    await bind(authz, "carol", "operator", "all");
    h.hv.addSnapshot(101, "snap1");
    const plan = await h.gate.planChange(
      { actor: BOB, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    expect(plan.destructive).toBe(true);
    const err = await h.gate.approve(BOB, "Bob", plan.id, plan.version).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "authz.denied" });
    expect((err as Error).message).toContain("cannot approve");
    const ok = await h.gate.approve(person("carol"), "Carol", plan.id, plan.version);
    expect(ok.status).toBe("approved");
  });

  it("the sole owner can approve their own destructive plan, flagged as a self-approval", async () => {
    const { h, authz } = await setup();
    await bind(authz, "alice", "owner", "all");
    await bind(authz, "vera", "viewer", "all"); // a viewer is not an approver
    h.hv.addSnapshot(101, "snap1");
    const plan = await h.gate.planChange(
      { actor: ALICE, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    expect(await h.gate.isSoleApprover(ALICE, plan)).toBe(true);
    const ok = await h.gate.approve(ALICE, "Alice", plan.id, plan.version);
    expect(ok.status).toBe("approved");
    const approval = await h.store.get<ApprovalRecord>("approval", ok.approvalId as string);
    expect(approval).toMatchObject({ selfApproved: true, selfApprovedReason: "no other approver" });
  });

  it("a group with no other signed-in member leaves the proposer the sole approver (ADR-0102)", async () => {
    const { h, authz } = await setup();
    await authz.addBinding("test", {
      principal: { kind: "group", id: "ops" },
      role: "owner",
      scope: "all",
    });
    await authz.rememberPerson({
      subject: "alice",
      issuer: "https://idp.test",
      displayName: "Alice",
      groups: ["ops"],
      idToken: "x",
    });
    h.hv.addSnapshot(101, "snap1");
    const plan = await h.gate.planChange(
      { actor: ALICE, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    expect(await h.gate.isSoleApprover(ALICE, plan)).toBe(true);
    await authz.rememberPerson({
      subject: "carol",
      issuer: "https://idp.test",
      displayName: "Carol",
      groups: ["other"],
      idToken: "x",
    });
    expect(await h.gate.isSoleApprover(ALICE, plan)).toBe(true);
  });

  it("a second owner, an in-scope operator or a signed-in member of a group means no self-approval", async () => {
    for (const extra of ["owner", "operator-in-scope", "group"] as const) {
      const { h, authz } = await setup();
      await bind(authz, "alice", "owner", "all");
      if (extra === "owner") await bind(authz, "bob", "owner", "all");
      if (extra === "operator-in-scope") await bind(authz, "bob", "operator", ["node:node-a"]);
      if (extra === "group") {
        await authz.addBinding("test", {
          principal: { kind: "group", id: "ops" },
          role: "operator",
          scope: "all",
        });
        // ADR-0102: a group counts through its members who have signed in.
        await authz.rememberPerson({
          subject: "bob",
          issuer: "https://idp.test",
          displayName: "Bob",
          groups: ["ops"],
          idToken: "x",
        });
      }
      h.hv.addSnapshot(101, "snap1");
      const plan = await h.gate.planChange(
        { actor: ALICE, surface: "ui" },
        { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
      );
      expect(await h.gate.isSoleApprover(ALICE, plan)).toBe(false);
      await expect(h.gate.approve(ALICE, "Alice", plan.id, plan.version)).rejects.toMatchObject({
        code: "authz.denied",
      });
    }
  });

  it("an operator whose scope misses the plan, or an agent binding, is not another approver", async () => {
    const { h, authz } = await setup();
    await bind(authz, "alice", "owner", "all");
    await bind(authz, "bob", "operator", ["node:node-b"]);
    await authz.addBinding("test", {
      principal: { kind: "agent", id: "key1" },
      role: "operator",
      scope: "all",
    });
    h.hv.addSnapshot(101, "snap1");
    const plan = await h.gate.planChange(
      { actor: ALICE, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    expect((await h.gate.approve(ALICE, "Alice", plan.id, plan.version)).status).toBe("approved");
  });

  it("approving from chat is decided by the same check as the plan page", async () => {
    const { h, authz } = await setup();
    await bind(authz, "alice", "owner", "all");
    await bind(authz, "bob", "operator", ["node:node-b"]);
    const plan = await h.gate.planChange(
      { actor: ALICE, surface: "ui" },
      { action: "vm.reboot", vmid: 101 },
    );
    await expect(
      h.gate.approve(BOB, "Bob", plan.id, plan.version, { via: "chat" }),
    ).rejects.toMatchObject({ code: "authz.denied" });
    expect(
      (await h.gate.approve(ALICE, "Alice", plan.id, plan.version, { via: "chat" })).status,
    ).toBe("approved");
  });

  it("the scheduler may plan but never approve", async () => {
    const { h } = await setup();
    const plan = await h.gate.planChange(
      { actor: { kind: "system" }, surface: "system" },
      { action: "vm.reboot", vmid: 101 },
    );
    expect(plan.status).toBe("pending");
    await expect(
      h.gate.approve({ kind: "system" }, "x", plan.id, plan.version),
    ).rejects.toMatchObject({
      code: "not-operator",
    });
  });

  it("an agent tier caps apply: a reversible key cannot apply a destructive plan", async () => {
    const { h, authz } = await setup();
    await bind(authz, "alice", "owner", "all");
    await h.store.put("agent-key", {
      id: "k1",
      version: 1,
      createdAt: new Date(),
      tier: "reversible",
    });
    h.hv.addSnapshot(101, "snap1");
    const plan = await h.gate.planChange(
      { actor: ALICE, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    await bind(authz, "bob", "owner", "all");
    const approved = await h.gate.approve(BOB, "Bob", plan.id, plan.version);
    await expect(
      h.gate.applyChange({ actor: { kind: "agent", keyId: "k1" }, surface: "mcp" }, approved.id),
    ).rejects.toMatchObject({ code: "authz.denied" });
  });

  it("under legacy nothing changes: an operator proposes and approves their own destructive plan", async () => {
    const { h } = await setup({ legacy: true });
    h.hv.addSnapshot(101, "snap1");
    const plan = await h.gate.planChange(
      { actor: operator, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    const approved = await h.gate.approve(operator, "Op", plan.id, plan.version);
    expect(approved.status).toBe("approved");
  });
});

describe("invokeOperation asks before running", () => {
  const services = async (opts: { legacy?: boolean } = {}) => {
    const { h, authz } = await setup(opts);
    return {
      h,
      authz,
      services: {
        store: h.store,
        hypervisor: h.hv,
        audit: h.audit,
        authz,
        gate: h.gate,
        clock: h.now,
      } as unknown as OperationServices,
    };
  };

  it("refuses a viewer's change and audits it as authz.denied, once", async () => {
    const { h, authz, services: svc } = await services();
    await bind(authz, "alice", "viewer", "all");
    const res = await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101 },
      { services: svc, actor: ALICE, surface: "mcp" },
    );
    expect(res).toMatchObject({ kind: "refused", code: "authz.denied" });
    const entries = await h.auditEntries();
    expect(entries.map((e) => `${e.tool}:${e.outcome}`)).toEqual(["authz.denied:refused"]);
    expect(entries[0]?.target).toMatchObject({
      action: "plan.propose",
      resource: "vm:101",
      via: "plan_change",
    });
  });

  it("decides with the tool's own action, its group, the projected input and a clean taint", async () => {
    const store = createMiniStore();
    const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
    const fake = createFakeAuthorization(roleRule);
    const authz = createAuthorizationService({ store, port: fake, audit });
    const h = makeHarness({ store, audit, authz });
    await bind(authz, "alice", "owner", "all");
    const svc = {
      store: h.store,
      hypervisor: h.hv,
      audit: h.audit,
      authz,
      gate: h.gate,
      clock: h.now,
    } as unknown as OperationServices;
    await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101, params: { ignored: true } },
      { services: svc, actor: ALICE, surface: "mcp" },
    );
    const seen = fake.requests.find((r) => r.action === "tool:plan_change");
    expect(seen).toMatchObject({
      action: "tool:plan_change",
      group: "plan.propose",
      resource: { key: "vm:101" },
      context: { taint: "clean", input: { action: "vm.reboot", vmid: 101 } },
    });
    // params is not typed for Cedar, so it never reaches the engine.
    expect(seen?.context.input).not.toHaveProperty("params");
  });

  it("lets a viewer read in scope and refuses a read out of scope", async () => {
    const { authz, services: svc } = await services();
    await bind(authz, "alice", "viewer", ["vm:101"]);
    const ok = await invokeOperation(
      operationRegistry,
      "get_vm",
      { vmid: 101 },
      { services: svc, actor: ALICE, surface: "mcp" },
    );
    expect(ok.kind).not.toBe("refused");
    const no = await invokeOperation(
      operationRegistry,
      "get_vm",
      { vmid: 102 },
      { services: svc, actor: ALICE, surface: "mcp" },
    );
    expect(no).toMatchObject({ kind: "refused", code: "authz.denied" });
  });

  it("refuses a read-only key a record or change, even when its tool set lists the tool", async () => {
    const { h, authz, services: svc } = await services();
    await h.store.put("agent-key", {
      id: "k1",
      version: 1,
      createdAt: new Date(),
      tier: "read-only",
    });
    const key: Actor = { kind: "agent", keyId: "k1" };
    const res = await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101 },
      { services: svc, actor: key, surface: "mcp" },
    );
    expect(res).toMatchObject({ kind: "refused", code: "authz.denied" });
    expect(await authz.tierAllows("k1", "plan.propose", { effect: "change" })).toBe(false);
  });

  it("runs everything as before under legacy", async () => {
    const { services: svc } = await services({ legacy: true });
    const res = await invokeOperation(
      operationRegistry,
      "list_vms",
      {},
      { services: svc, actor: ALICE, surface: "mcp" },
    );
    expect(res.kind).not.toBe("refused");
  });
});
