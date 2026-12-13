// Spec 133 SC4 and ADR-0126: the household role at the authorization service.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import {
  type Actor,
  createAuthorizationService,
  createFakeAuthorization,
  createLegacyAuthorization,
  createParentage,
  ESTATE_RESOURCE,
  HOUSEHOLD_RESOURCE,
  type Identity,
  SETTINGS_RESOURCE,
} from "../src/index.js";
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

const make = () => {
  const store = createMiniStore();
  const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
  const authz = createAuthorizationService({
    store,
    port: createFakeAuthorization(roleRule),
    audit,
    parentage: createParentage({
      vms: () => [{ vmid: 100, node: "n1" }],
      hosts: () => [],
      workloadStack: () => null,
    }),
  });
  return { authz };
};

const household = { kind: "user", id: "kid" } as const;

describe("the household role", () => {
  it("is admitted at sign-in by its binding alone", async () => {
    const { authz } = make();
    expect(await authz.admits(identity("kid"))).toBe(false);
    await authz.addBinding("owner", { principal: household, role: "household", scope: "all" });
    expect(await authz.admits(identity("kid"))).toBe(true);
    expect(await authz.admits(identity("someone-else"))).toBe(false);
  });

  it("reads the status page and is refused everything else", async () => {
    const { authz } = make();
    await authz.addBinding("owner", { principal: household, role: "household", scope: "all" });
    const kid = user("kid");
    expect((await authz.check(kid, "read", HOUSEHOLD_RESOURCE)).decision).toBe("allow");
    expect(await authz.canViewHousehold(kid)).toBe(true);
    for (const resource of [ESTATE_RESOURCE, SETTINGS_RESOURCE, "vm:100", "node:n1"]) {
      expect((await authz.check(kid, "read", resource)).decision, resource).toBe("deny");
    }
    expect((await authz.check(kid, "change", "vm:100")).decision).toBe("deny");
    expect((await authz.check(kid, "settings.manage", SETTINGS_RESOURCE)).decision).toBe("deny");
    expect(await authz.canRead(kid, "vm:100")).toBe(false);
  });

  it("is refused every list: it does not count as a binding that may list", async () => {
    const { authz } = make();
    await authz.addBinding("owner", { principal: household, role: "household", scope: "all" });
    const kid = user("kid");
    expect(await authz.mayList(kid)).toBe(false);
    expect(
      await authz.filterReadable(kid, [{ key: "vm:100" }, { key: null }], (i) => i.key),
    ).toEqual([]);
  });

  it("is household-only only while it is the only role the person holds", async () => {
    const { authz } = make();
    await authz.addBinding("owner", { principal: household, role: "household", scope: "all" });
    const kid = user("kid");
    expect(await authz.householdOnly(kid)).toBe(true);
    expect(await authz.rolesOf(kid)).toEqual(["household"]);
    await authz.addBinding("owner", { principal: household, role: "viewer", scope: "all" });
    expect(await authz.householdOnly(kid)).toBe(false);
    expect(await authz.mayList(kid)).toBe(true);
    expect(await authz.canViewHousehold(kid)).toBe(true);
  });

  it("is reached through a group binding", async () => {
    const { authz } = make();
    await authz.addBinding("owner", {
      principal: { kind: "group", id: "family" },
      role: "household",
      scope: "all",
    });
    await authz.rememberPerson(identity("kid", ["family"]));
    expect(await authz.admits(identity("kid", ["family"]))).toBe(true);
    expect(await authz.householdOnly(user("kid"))).toBe(true);
    expect((await authz.check(user("kid"), "read", HOUSEHOLD_RESOURCE)).decision).toBe("allow");
  });

  it("lets any other binding view the page, and nobody without one", async () => {
    const { authz } = make();
    expect(await authz.canViewHousehold(user("nobody"))).toBe(false);
    await authz.addBinding("owner", {
      principal: { kind: "user", id: "scoped" },
      role: "operator",
      scope: ["vm:100"],
    });
    expect(await authz.canViewHousehold(user("scoped"))).toBe(true);
    expect(await authz.canViewHousehold({ kind: "anonymous" })).toBe(false);
  });

  it("cannot be given to an agent key, and covers the status page only", async () => {
    const { authz } = make();
    await expect(
      authz.addBinding("owner", {
        principal: { kind: "agent", id: "key-1" },
        role: "household",
        scope: "all",
      }),
    ).rejects.toThrow(/agent key/);
    await expect(
      authz.addBinding("owner", { principal: household, role: "household", scope: ["vm:100"] }),
    ).rejects.toThrow(/scope must be `all`/);
  });

  it("names the household role in a refusal on the status page", async () => {
    const { authz } = make();
    const d = await authz.check(user("nobody"), "read", HOUSEHOLD_RESOURCE);
    expect(authz.refusal("read", HOUSEHOLD_RESOURCE, d).message).toMatch(/household role/);
  });
});

describe("with no enforcement (legacy)", () => {
  it("has no household members, and every signed-in person may view the page", async () => {
    const store = createMiniStore();
    const authz = createAuthorizationService({
      store,
      port: createLegacyAuthorization(),
      audit: createAuditService(store, () => new Date("2026-01-01T00:00:00Z")),
    });
    expect(await authz.householdOnly(user("a"))).toBe(false);
    expect(await authz.canViewHousehold(user("a"))).toBe(true);
    expect(await authz.canViewHousehold({ kind: "anonymous" })).toBe(false);
    expect(await authz.admits(identity("kid"))).toBe(false);
  });
});
