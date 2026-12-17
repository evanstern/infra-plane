// Spec 181 SC4: `sandbox.open` is in `change`, so an operator may open one; `sandbox.open.elevated`
// is in no group, so no role grants it and a policy a deployment writes can. Limits are context.
import type { AuthzBinding, AuthzRequest } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createCedarAuthorization } from "../src/index.js";

const binding = (kind: "user" | "agent", role: AuthzBinding["role"]): AuthzBinding => ({
  id: "b1",
  principal: { kind, id: "p1" },
  role,
  scope: "all",
  createdBy: "t",
  createdAt: "",
});

const sandbox = {
  image: "check-tools",
  cpu: 1,
  memoryMb: 512,
  diskMb: 2048,
  network: "none",
  purpose: "check",
};

const open = (
  principal: AuthzRequest["principal"],
  bindings: AuthzBinding[],
  action: "sandbox.open" | "sandbox.open.elevated",
  over: Partial<typeof sandbox> = {},
): AuthzRequest => ({
  principal,
  action,
  ...(action === "sandbox.open" ? { group: "change" as const } : {}),
  resource: { key: "estate", ancestors: [] },
  context: { effect: "change", sandbox: { ...sandbox, ...over } },
  bindings,
});

const user = { kind: "user", id: "p1", groups: [] } as const;
const agentKey = { kind: "agent", id: "p1", tier: "destructive" } as const;

describe("sandbox actions in Cedar", () => {
  const base = createCedarAuthorization({});

  it("validates the schema", () => {
    expect(base.validate()).toEqual({ ok: true, errors: [] });
  });

  it("an operator may open; a viewer may not", () => {
    expect(base.decide(open(user, [binding("user", "operator")], "sandbox.open")).decision).toBe(
      "allow",
    );
    expect(base.decide(open(user, [binding("user", "viewer")], "sandbox.open")).decision).toBe(
      "deny",
    );
  });

  it("an operator and an agent are denied the elevated action by default", () => {
    expect(
      base.decide(open(user, [binding("user", "operator")], "sandbox.open.elevated", { cpu: 4 }))
        .decision,
    ).toBe("deny");
    expect(
      base.decide(open(agentKey, [binding("agent", "operator")], "sandbox.open.elevated")).decision,
    ).toBe("deny");
  });

  it("a deployment policy can allow an agent, within limits it states", () => {
    const port = createCedarAuthorization({
      extraPolicies: [
        {
          name: "mine.cedar",
          text: `@id("agents-small-sandbox")
permit (principal is AgentKey, action == Action::"sandbox.open.elevated", resource)
when { context.cpu <= 2 && context.memoryMb <= 1024 && context.network == "none" };`,
        },
      ],
    });
    expect(port.validate().ok).toBe(true);
    const agent = [binding("agent", "operator")];
    const small = port.decide(open(agentKey, agent, "sandbox.open.elevated", { cpu: 2 }));
    expect(small.decision).toBe("allow");
    expect(small.policyIds).toContain("agents-small-sandbox");
    expect(port.decide(open(agentKey, agent, "sandbox.open.elevated", { cpu: 4 })).decision).toBe(
      "deny",
    );
  });

  it("a forbid on the group action also stops sandbox.open", () => {
    const port = createCedarAuthorization({
      extraPolicies: [
        {
          name: "mine.cedar",
          text: `@id("no-sandbox")
forbid (principal, action == Action::"sandbox.open", resource) when { context.network != "none" };`,
        },
      ],
    });
    const ops = [binding("user", "operator")];
    expect(
      port.decide(open(user, ops, "sandbox.open", { network: "allow:192.0.2.10" })).decision,
    ).toBe("deny");
    expect(port.decide(open(user, ops, "sandbox.open")).decision).toBe("allow");
  });
});
