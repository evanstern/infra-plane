import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import {
  type Actor,
  createAuthorizationService,
  createFakeAuthorization,
  createLegacyAuthorization,
  createParentage,
  type Identity,
} from "../src/index.js";
import type { StoredRecord } from "../src/ports/record-store.js";
import { roleRule } from "./support/authz-rule.js";
import { createMiniStore } from "./support/mini-store.js";

const user = (subject: string): Actor => ({
  kind: "operator",
  subject,
  issuer: "https://idp.test",
});
const identity = (subject: string, groups: string[] = []): Identity => ({
  subject,
  issuer: "https://idp.test",
  displayName: subject,
  groups,
  idToken: "x",
});

const make = (opts: { legacy?: boolean } = {}) => {
  const store = createMiniStore();
  const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
  const port = opts.legacy ? createLegacyAuthorization() : createFakeAuthorization(roleRule);
  const parentage = createParentage({
    vms: () => [
      { vmid: 100, node: "n1" },
      { vmid: 200, node: "n2" },
    ],
    hosts: () => [{ name: "h1", vmid: 100, stacks: ["web"] }],
    workloadStack: () => "web",
  });
  const authz = createAuthorizationService({ store, port, audit, parentage });
  return { store, audit, authz };
};

describe("authorization service: bindings", () => {
  it("adds, lists, updates and removes a binding", async () => {
    const { authz } = make();
    const b = await authz.addBinding("owner-1", {
      principal: { kind: "user", id: "alice" },
      role: "operator",
      scope: ["vm:100", "vm:100", "node:n1"],
    });
    expect(b.scope).toEqual(["vm:100", "node:n1"]);
    expect(await authz.listBindings()).toHaveLength(1);
    const u = await authz.updateBinding(b.id, {
      principal: { kind: "user", id: "alice" },
      role: "viewer",
      scope: "all",
    });
    expect(u.role).toBe("viewer");
    await authz.removeBinding(b.id);
    expect(await authz.listBindings()).toHaveLength(0);
  });

  it("refuses bad input", async () => {
    const { authz } = make();
    await expect(
      authz.addBinding("x", { principal: { kind: "user", id: " " }, role: "viewer", scope: "all" }),
    ).rejects.toThrow(/principal id/);
    await expect(
      authz.addBinding("x", { principal: { kind: "user", id: "a" }, role: "viewer", scope: [] }),
    ).rejects.toThrow(/scope/);
    await expect(
      authz.addBinding("x", {
        principal: { kind: "user", id: "a" },
        role: "viewer",
        scope: ["nope"],
      }),
    ).rejects.toThrow(/entity key/);
    await expect(
      authz.addBinding("x", {
        principal: { kind: "user", id: "a" },
        role: "owner",
        scope: ["vm:1"],
      }),
    ).rejects.toThrow(/owner/);
  });

  it("refuses removing or downgrading the last owner (authz.last_owner)", async () => {
    const { authz } = make();
    const only = await authz.addBinding("seed", {
      principal: { kind: "user", id: "alice" },
      role: "owner",
      scope: "all",
    });
    await expect(authz.removeBinding(only.id)).rejects.toMatchObject({ code: "authz.last_owner" });
    await expect(
      authz.updateBinding(only.id, { principal: only.principal, role: "operator", scope: "all" }),
    ).rejects.toMatchObject({ code: "authz.last_owner" });
    const second = await authz.addBinding("alice", {
      principal: { kind: "group", id: "admins" },
      role: "owner",
      scope: "all",
    });
    await authz.removeBinding(only.id);
    await expect(authz.removeBinding(second.id)).rejects.toMatchObject({
      code: "authz.last_owner",
    });
  });

  it("seeds owners from the operator settings once, and bindings from a file idempotently", async () => {
    const { authz } = make();
    expect(await authz.seedOwners({ subjects: ["alice"], groups: ["ops"] })).toBe(2);
    expect(await authz.seedOwners({ subjects: ["bob"], groups: [] })).toBe(0);
    const file = [
      {
        principal: { kind: "user", id: "viewer-1" } as const,
        role: "viewer" as const,
        scope: "all" as const,
      },
    ];
    expect(await authz.seedBindings(file)).toBe(1);
    expect(await authz.seedBindings(file)).toBe(0);
    expect((await authz.listBindings()).map((b) => b.principal.id).sort()).toEqual([
      "alice",
      "ops",
      "viewer-1",
    ]);
  });
});

describe("authorization service: decisions", () => {
  it("admits a person with any binding, by subject or by group", async () => {
    const { authz } = make();
    await authz.addBinding("s", {
      principal: { kind: "user", id: "alice" },
      role: "viewer",
      scope: "all",
    });
    await authz.addBinding("s", {
      principal: { kind: "group", id: "family" },
      role: "viewer",
      scope: "all",
    });
    expect(await authz.admits(identity("alice"))).toBe(true);
    expect(await authz.admits(identity("kid", ["family"]))).toBe(true);
    expect(await authz.admits(identity("stranger", ["other"]))).toBe(false);
  });

  it("uses the groups remembered at sign-in", async () => {
    const { authz } = make();
    await authz.addBinding("s", {
      principal: { kind: "group", id: "family" },
      role: "viewer",
      scope: "all",
    });
    expect((await authz.check(user("kid"), "read", "vm:100")).decision).toBe("deny");
    await authz.rememberPerson(identity("kid", ["family"]));
    await authz.rememberPerson(identity("kid", ["family"]));
    expect((await authz.check(user("kid"), "read", "vm:100")).decision).toBe("allow");
    expect((await authz.listPeople()).map((p) => p.subject)).toEqual(["kid"]);
  });

  it("places a resource under its node, so a node scope covers its VMs, hosts and stacks", async () => {
    const { authz } = make();
    await authz.addBinding("s", {
      principal: { kind: "user", id: "alice" },
      role: "operator",
      scope: ["node:n1"],
    });
    const a = user("alice");
    expect((await authz.check(a, "change", "vm:100")).decision).toBe("allow");
    expect((await authz.check(a, "change", "stack:h1/web")).decision).toBe("allow");
    expect((await authz.check(a, "change", "workload:h1/abc")).decision).toBe("allow");
    expect((await authz.check(a, "change", "vm:200")).decision).toBe("deny");
    expect((await authz.check(a, "change", "estate")).decision).toBe("deny");
  });

  it("filters a list to what the caller may read", async () => {
    const { authz } = make();
    await authz.addBinding("s", {
      principal: { kind: "user", id: "alice" },
      role: "viewer",
      scope: ["vm:100"],
    });
    const items = [
      { id: "a", key: "vm:100" },
      { id: "b", key: "vm:200" },
      { id: "c", key: null },
    ];
    expect(
      (await authz.filterReadable(user("alice"), items, (i) => i.key)).map((i) => i.id),
    ).toEqual(["a"]);
    await authz.addBinding("s", {
      principal: { kind: "user", id: "bob" },
      role: "viewer",
      scope: "all",
    });
    expect((await authz.filterReadable(user("bob"), items, (i) => i.key)).map((i) => i.id)).toEqual(
      ["a", "b", "c"],
    );
  });

  it("audits a denial as authz.denied with the policy ids, and names no one else's binding", async () => {
    const { authz, audit, store } = make();
    await authz.addBinding("s", {
      principal: { kind: "user", id: "alice" },
      role: "viewer",
      scope: "all",
    });
    const d = await authz.check(user("alice"), "change", "vm:100");
    const err = await authz.denied(user("alice"), "change", "vm:100", d, {
      surface: "ui",
      tool: "x",
    });
    expect(err.code).toBe("authz.denied");
    expect(err.message).toContain("operator role");
    expect(err.message).not.toContain("viewer-binding");
    const entries = (
      await store.query<StoredRecord & { tool: string; outcome: string }>(
        "audit",
        {},
        { limit: 10 },
      )
    ).items;
    expect(entries.map((e) => `${e.tool}:${e.outcome}`)).toEqual(["authz.denied:refused"]);
    expect((await audit.verify()).intact).toBe(true);
  });

  it("an agent key without a binding is an operator over everything, capped by its tier", async () => {
    const { authz, store } = make();
    await store.put("agent-key", {
      id: "k1",
      version: 1,
      createdAt: new Date(),
      toolSet: null,
      tier: "read-only",
    });
    const k: Actor = { kind: "agent", keyId: "k1" };
    expect((await authz.check(k, "read", "vm:1", { effect: "read" })).decision).toBe("allow");
    expect((await authz.check(k, "record", "vm:1", { effect: "record" })).decision).toBe("deny");
    expect(await authz.tierAllows("k1", "record", { effect: "record" })).toBe(false);
  });

  it("migrates a key without a tier to what its tool set allows today", async () => {
    const { authz, store } = make();
    await store.put("agent-key", { id: "old", version: 1, createdAt: new Date(), toolSet: null });
    await store.put("agent-key", {
      id: "inv",
      version: 1,
      createdAt: new Date(),
      toolSet: "agent.investigator",
    });
    expect(
      await authz.tierAllows("old", "plan.apply", { effect: "change", reversible: false }),
    ).toBe(true);
    expect(
      await authz.tierAllows("inv", "plan.apply", { effect: "change", reversible: false }),
    ).toBe(false);
    expect(await authz.tierAllows("inv", "record", { effect: "record" })).toBe(true);
  });

  it("checkAccess answers for a principal that is not the caller", async () => {
    const { authz } = make();
    await authz.addBinding("s", {
      principal: { kind: "group", id: "family" },
      role: "viewer",
      scope: "all",
    });
    const r = await authz.checkAccess({
      principal: { kind: "group", id: "family" },
      action: "read",
      resource: "vm:1",
    });
    expect(r.decision).toBe("allow");
    expect(r.policyIds).toHaveLength(1);
    const w = await authz.checkAccess({
      principal: { kind: "group", id: "family" },
      action: "change",
      resource: "vm:1",
    });
    expect(w.decision).toBe("deny");
  });
});

describe("authorization service under legacy", () => {
  it("passes every operator through and reads no bindings", async () => {
    const { authz } = make({ legacy: true });
    expect(authz.enforcing).toBe(false);
    expect((await authz.check(user("anyone"), "settings.manage", "settings")).decision).toBe(
      "allow",
    );
    await expect(
      authz.enforce(user("anyone"), "change", "vm:1", undefined, { surface: "ui", tool: "t" }),
    ).resolves.toBeUndefined();
    expect(await authz.filterReadable(user("x"), [1, 2], () => "vm:9")).toEqual([1, 2]);
    expect(await authz.admits(identity("anyone"))).toBe(false);
  });
});
