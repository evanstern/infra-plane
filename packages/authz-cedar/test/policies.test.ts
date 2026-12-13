import { describe, expect, it } from "vitest";
import { createCedarAuthorization, SHIPPED_BASE_POLICIES, SHIPPED_SCHEMA } from "../src/index.js";

describe("cedar adapter policy loading", () => {
  it("validates the shipped schema and base policies", () => {
    const port = createCedarAuthorization();
    expect(port.validate()).toEqual({ ok: true, errors: [] });
    expect(port.capabilities().policySources).toEqual(["base.cedar"]);
    expect(SHIPPED_SCHEMA).toContain("entity AgentKey");
    expect(SHIPPED_BASE_POLICIES).toContain("forbid-self-approval");
  });

  it("accepts a deployment policy that fits the schema and names it in the sources", () => {
    const port = createCedarAuthorization({
      extraPolicies: [
        {
          name: "household.cedar",
          text: `@id("night-freeze")
@reason("changes are frozen")
forbid (principal, action == Action::"plan.apply", resource) when { context.destructive };`,
        },
      ],
    });
    expect(port.validate().ok).toBe(true);
    expect(port.capabilities().policySources).toEqual(["base.cedar", "household.cedar"]);
    const d = port.decide({
      principal: { kind: "user", id: "a", groups: [] },
      action: "plan.apply",
      resource: { key: "vm:1", ancestors: [] },
      context: { effect: "change", destructive: true },
      bindings: [
        {
          id: "b1",
          principal: { kind: "user", id: "a" },
          role: "owner",
          scope: "all",
          createdBy: "t",
          createdAt: "",
        },
      ],
    });
    expect(d.decision).toBe("deny");
    expect(d.policyIds).toEqual(["night-freeze"]);
    expect(d.reason).toBe("changes are frozen");
  });

  it("names the policy that does not validate against the schema", () => {
    const port = createCedarAuthorization({
      extraPolicies: [
        {
          name: "bad.cedar",
          text: `@id("typo-attribute")
permit (principal, action == Action::"read", resource) when { principal.nonexistent == "x" };`,
        },
      ],
    });
    const v = port.validate();
    expect(v.ok).toBe(false);
    expect(v.errors.map((e) => e.policyId)).toContain("typo-attribute");
  });

  it("reports a policy that does not parse, with its file name", () => {
    const v = createCedarAuthorization({
      extraPolicies: [{ name: "broken.cedar", text: "permit (principal action resource" }],
    }).validate();
    expect(v.ok).toBe(false);
    expect(v.errors[0]?.policyId).toBe("broken.cedar");
  });

  it("refuses a duplicate policy id and denies every request while the set is broken", () => {
    const port = createCedarAuthorization({
      extraPolicies: [
        {
          name: "dup.cedar",
          text: `@id("forbid-self-approval")\nforbid (principal, action, resource);`,
        },
      ],
    });
    expect(port.validate().errors.map((e) => e.policyId)).toContain("forbid-self-approval");
    const d = port.decide({
      principal: { kind: "user", id: "a", groups: [] },
      action: "read",
      resource: { key: "vm:1", ancestors: [] },
      context: {},
      bindings: [
        {
          id: "b",
          principal: { kind: "user", id: "a" },
          role: "owner",
          scope: "all",
          createdBy: "t",
          createdAt: "",
        },
      ],
    });
    expect(d.decision).toBe("deny");
  });
});
