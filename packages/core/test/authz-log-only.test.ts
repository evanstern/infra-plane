import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { projectAuditSpans } from "../src/app/audit-spans.js";
import {
  type Actor,
  createAuthorizationService,
  createFakeAuthorization,
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "../src/index.js";
import { roleRule } from "./support/authz-rule.js";
import { makeHarness } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";

const ALICE: Actor = { kind: "operator", subject: "alice", issuer: "https://idp.test" };

describe("a log-only policy that would deny", () => {
  it("lets the call run and writes an authz.would_deny row with the policy ids", async () => {
    const store = createMiniStore();
    const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
    const port = createFakeAuthorization((r) => {
      const d = roleRule(r);
      return r.action === "tool:plan_change" && d.decision === "allow"
        ? { ...d, wouldDeny: { policyIds: ["trial-no-reboot"] } }
        : d;
    });
    const authz = createAuthorizationService({ store, port, audit });
    const h = makeHarness({ store, audit, authz });
    await authz.addBinding("t", {
      principal: { kind: "user", id: "alice" },
      role: "owner",
      scope: "all",
    });
    const services = {
      store: h.store,
      hypervisor: h.hv,
      audit: h.audit,
      authz,
      gate: h.gate,
      clock: h.now,
    } as unknown as OperationServices;
    const res = await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101 },
      { services, actor: ALICE, surface: "mcp" },
    );
    expect(res.kind).toBe("ok");
    const rows = await h.auditEntries();
    const would = rows.find((r) => r.tool === "authz.would_deny");
    expect(would).toMatchObject({
      outcome: "allowed",
      actorKey: "operator:https://idp.test|alice",
      target: { action: "tool:plan_change", resource: "vm:101", via: "plan_change" },
      args: { policyIds: ["trial-no-reboot"] },
    });
    expect(rows.some((r) => r.tool === "plan_change" && r.outcome === "succeeded")).toBe(true);
    const span = projectAuditSpans(rows).find((s) => s.name === "authz.would_deny");
    expect(span?.attributes["authz.would_deny"]).toBe(true);
    expect(span?.attributes["authz.policy_ids"]).toBe("trial-no-reboot");
  });
});

describe("policy ids on every decision", () => {
  it("an allowed call's rows and spans carry the deciding policies, a denial's too", async () => {
    const store = createMiniStore();
    const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
    const authz = createAuthorizationService({
      store,
      port: createFakeAuthorization(roleRule),
      audit,
    });
    const h = makeHarness({ store, audit, authz });
    await authz.addBinding("t", {
      principal: { kind: "user", id: "alice" },
      role: "viewer",
      scope: "all",
    });
    const services = {
      store: h.store,
      hypervisor: h.hv,
      audit: h.audit,
      authz,
      gate: h.gate,
      clock: h.now,
    } as unknown as OperationServices;
    await invokeOperation(
      operationRegistry,
      "get_vm",
      { vmid: 101 },
      { services, actor: ALICE, surface: "mcp" },
    );
    await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101 },
      { services, actor: ALICE, surface: "mcp" },
    );
    const rows = await h.auditEntries();
    const read = rows.filter((r) => r.tool === "get_vm");
    expect(read.length).toBeGreaterThan(0);
    for (const r of read) expect(r.authz?.decision).toBe("allow");
    const denied = rows.find((r) => r.tool === "authz.denied");
    expect(denied?.authz?.decision).toBe("deny");
    const spans = projectAuditSpans(rows);
    expect(
      spans.find((s) => s.attributes["infra_plane.tool"] === "authz.denied")?.attributes,
    ).toMatchObject({
      "authz.decision": "deny",
    });
    expect(
      spans.find((s) => s.attributes["infra_plane.tool"] === "get_vm")?.attributes,
    ).toMatchObject({
      "authz.decision": "allow",
    });
  });
});
