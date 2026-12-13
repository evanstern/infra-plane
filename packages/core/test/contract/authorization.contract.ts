// Contract suite for AuthorizationPort (ADR-0100, spec 113). Every adapter passes the shape checks;
// an adapter that enforces roles (`semantics: "roles"`) also passes the role-model checks.
import { describe, expect, it } from "vitest";
import type {
  AuthorizationPort,
  AuthzAction,
  AuthzBinding,
  AuthzContext,
  AuthzPrincipal,
  AuthzRequest,
} from "../../src/index.js";

export interface AuthorizationContractOptions {
  /** `roles`: the adapter implements the role model of ADR-0100 over the bindings in a request. */
  readonly semantics: "roles" | "any";
}

const user = (id: string, groups: string[] = []): AuthzPrincipal => ({ kind: "user", id, groups });
const agent = (id: string, tier: "read-only" | "reversible" | "destructive"): AuthzPrincipal => ({
  kind: "agent",
  id,
  tier,
});
const binding = (
  id: string,
  principal: AuthzBinding["principal"],
  role: AuthzBinding["role"],
  scope: AuthzBinding["scope"] = "all",
): AuthzBinding => ({
  id,
  principal,
  role,
  scope,
  createdBy: "test",
  createdAt: "2026-01-01T00:00:00Z",
});

const req = (
  principal: AuthzPrincipal,
  action: AuthzAction,
  resource: string,
  bindings: AuthzBinding[],
  opts: { ancestors?: string[]; context?: AuthzContext } = {},
): AuthzRequest => ({
  principal,
  action,
  resource: { key: resource, ancestors: opts.ancestors ?? [] },
  context: opts.context ?? { effect: action === "read" ? "read" : "change" },
  bindings,
});

export const authorizationContract = (
  name: string,
  make: () => AuthorizationPort,
  options: AuthorizationContractOptions,
): void => {
  describe(`AuthorizationPort contract: ${name}`, () => {
    it("names its engine and validates", () => {
      const port = make();
      expect(port.capabilities().engine).toBeTypeOf("string");
      expect(Array.isArray(port.capabilities().policySources)).toBe(true);
      expect(port.validate().ok).toBe(true);
    });

    it("answers with a decision, policy ids and a reason", () => {
      const port = make();
      const d = port.decide(
        req(user("a"), "read", "vm:100", [binding("b1", { kind: "user", id: "a" }, "owner")]),
      );
      expect(["allow", "deny"]).toContain(d.decision);
      expect(Array.isArray(d.policyIds)).toBe(true);
      expect(d.reason).toBeTypeOf("string");
    });

    it("never lets an agent key decide a plan or manage settings", () => {
      const port = make();
      const b = [binding("b1", { kind: "agent", id: "k" }, "owner")];
      for (const action of ["plan.approve", "plan.reject", "settings.manage"] as const) {
        expect(port.decide(req(agent("k", "destructive"), action, "estate", b)).decision).toBe(
          "deny",
        );
      }
    });

    if (options.semantics !== "roles") return;

    it("denies a principal that holds no binding", () => {
      expect(make().decide(req(user("a"), "read", "vm:100", [])).decision).toBe("deny");
    });

    it("owner may do everything, including settings", () => {
      const port = make();
      const b = [binding("own", { kind: "user", id: "a" }, "owner")];
      for (const action of [
        "read",
        "record",
        "change",
        "plan.propose",
        "plan.approve",
        "plan.apply",
        "plan.reject",
      ] as const) {
        expect(port.decide(req(user("a"), action, "vm:100", b)).decision).toBe("allow");
      }
      const d = port.decide(req(user("a"), "settings.manage", "settings", b));
      expect(d.decision).toBe("allow");
      expect(d.policyIds).toContain("own");
    });

    it("viewer reads and nothing else; operator may not manage settings", () => {
      const port = make();
      const v = [binding("v", { kind: "user", id: "a" }, "viewer")];
      expect(port.decide(req(user("a"), "read", "vm:100", v)).decision).toBe("allow");
      for (const action of [
        "record",
        "change",
        "plan.propose",
        "plan.approve",
        "plan.apply",
        "plan.reject",
        "settings.manage",
      ] as const) {
        expect(port.decide(req(user("a"), action, "vm:100", v)).decision).toBe("deny");
      }
      const o = [binding("o", { kind: "user", id: "a" }, "operator")];
      expect(port.decide(req(user("a"), "plan.approve", "vm:100", o)).decision).toBe("allow");
      expect(port.decide(req(user("a"), "settings.manage", "settings", o)).decision).toBe("deny");
    });

    it("a scope covers the entity and what sits under it, and nothing else", () => {
      const port = make();
      const b = [binding("s", { kind: "user", id: "a" }, "operator", ["node:n1"])];
      const within = port.decide(req(user("a"), "change", "vm:100", b, { ancestors: ["node:n1"] }));
      expect(within.decision).toBe("allow");
      expect(within.policyIds).toContain("s");
      expect(port.decide(req(user("a"), "change", "node:n1", b)).decision).toBe("allow");
      expect(
        port.decide(req(user("a"), "change", "vm:200", b, { ancestors: ["node:n2"] })).decision,
      ).toBe("deny");
      expect(port.decide(req(user("a"), "change", "estate", b)).decision).toBe("deny");
    });

    it("a group binding reaches its members", () => {
      const port = make();
      const b = [binding("g", { kind: "group", id: "ops" }, "viewer")];
      expect(port.decide(req(user("a", ["ops"]), "read", "vm:1", b)).decision).toBe("allow");
      expect(port.decide(req(user("a", ["other"]), "read", "vm:1", b)).decision).toBe("deny");
    });

    it("the proposer of a destructive plan cannot approve it", () => {
      const port = make();
      const b = [binding("o", { kind: "user", id: "a" }, "operator")];
      const self = port.decide(
        req(user("a"), "plan.approve", "vm:1", b, {
          context: { effect: "change", destructive: true, proposedBySelf: true, otherApprovers: 1 },
        }),
      );
      expect(self.decision).toBe("deny");
      expect(self.policyIds).toContain("forbid-self-approval");
      // With no other approver the proposer may approve; the service computes the count.
      const sole = port.decide(
        req(user("a"), "plan.approve", "vm:1", b, {
          context: { effect: "change", destructive: true, proposedBySelf: true, otherApprovers: 0 },
        }),
      );
      expect(sole.decision).toBe("allow");
      const other = port.decide(
        req(user("a"), "plan.approve", "vm:1", b, {
          context: { effect: "change", destructive: true, proposedBySelf: false },
        }),
      );
      expect(other.decision).toBe("allow");
      const plain = port.decide(
        req(user("a"), "plan.approve", "vm:1", b, {
          context: { effect: "change", destructive: false, proposedBySelf: true },
        }),
      );
      expect(plain.decision).toBe("allow");
    });

    it("an agent tier caps the effect class whatever its role", () => {
      const port = make();
      const b = [binding("k", { kind: "agent", id: "k" }, "operator")];
      const ask = (
        tier: "read-only" | "reversible" | "destructive",
        ctx: AuthzContext,
        action: AuthzAction = "change",
      ) => port.decide(req(agent("k", tier), action, "vm:1", b, { context: ctx })).decision;
      expect(ask("read-only", { effect: "read" }, "read")).toBe("allow");
      expect(ask("read-only", { effect: "record" }, "record")).toBe("deny");
      expect(ask("read-only", { effect: "change", reversible: true }, "plan.propose")).toBe("deny");
      expect(ask("reversible", { effect: "record" }, "record")).toBe("allow");
      expect(ask("reversible", { effect: "change", reversible: true })).toBe("allow");
      expect(ask("reversible", { effect: "change", reversible: false })).toBe("deny");
      expect(ask("destructive", { effect: "change", reversible: false })).toBe("allow");
    });

    it("household reads the status page and nothing else (ADR-0126)", () => {
      const port = make();
      const h = [binding("hh", { kind: "user", id: "a" }, "household")];
      const page = port.decide(req(user("a"), "read", "household-status", h));
      expect(page.decision).toBe("allow");
      expect(page.policyIds).toContain("hh");
      for (const resource of ["estate", "settings", "vm:100", "node:n1", "stack:h1/web"]) {
        expect(port.decide(req(user("a"), "read", resource, h)).decision, resource).toBe("deny");
      }
      for (const action of [
        "record",
        "change",
        "plan.propose",
        "plan.approve",
        "plan.apply",
        "plan.reject",
        "settings.manage",
      ] as const) {
        expect(port.decide(req(user("a"), action, "household-status", h)).decision, action).toBe(
          "deny",
        );
      }
    });

    it("a household group binding reaches its members, and the role confers nothing on a stranger", () => {
      const port = make();
      const h = [binding("hg", { kind: "group", id: "family" }, "household")];
      expect(port.decide(req(user("a", ["family"]), "read", "household-status", h)).decision).toBe(
        "allow",
      );
      expect(port.decide(req(user("a"), "read", "household-status", [])).decision).toBe("deny");
    });

    it("an owner or operator is not shut out of the status page", () => {
      const port = make();
      expect(
        port.decide(
          req(user("a"), "read", "household-status", [
            binding("own", { kind: "user", id: "a" }, "owner"),
          ]),
        ).decision,
      ).toBe("allow");
      expect(
        port.decide(
          req(user("a"), "read", "household-status", [
            binding("op", { kind: "user", id: "a" }, "operator"),
          ]),
        ).decision,
      ).toBe("allow");
    });
  });
};
