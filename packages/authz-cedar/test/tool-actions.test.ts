import type { AuthzBinding, AuthzRequest } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createCedarAuthorization } from "../src/index.js";

const operator: AuthzBinding = {
  id: "b1",
  principal: { kind: "agent", id: "key-1" },
  role: "operator",
  scope: "all",
  createdBy: "t",
  createdAt: "",
};

const POLICY = `@id("no-vm-900-reboot")
@reason("vm 900 is never rebooted by an agent key")
forbid (principal is AgentKey, action == Action::"tool:plan_change", resource)
when { context has input && context.input.action == "vm.reboot" && context.input has vmid && context.input.vmid == 900 };`;

const request = (over: Partial<AuthzRequest> & Pick<AuthzRequest, "context">): AuthzRequest => ({
  principal: { kind: "agent", id: "key-1", tier: "destructive" },
  action: "tool:plan_change",
  group: "plan.propose",
  resource: { key: "vm:900", ancestors: [] },
  bindings: [operator],
  ...over,
});

describe("tool actions in Cedar", () => {
  const port = createCedarAuthorization({ extraPolicies: [{ name: "mine.cedar", text: POLICY }] });

  it("validates a policy that reads context.input", () => {
    expect(port.validate()).toEqual({ ok: true, errors: [] });
  });

  it("an argument policy denies exactly the calls it names", () => {
    const denied = port.decide(
      request({ context: { effect: "change", input: { action: "vm.reboot", vmid: 900 } } }),
    );
    expect(denied.decision).toBe("deny");
    expect(denied.policyIds).toEqual(["no-vm-900-reboot"]);
    expect(denied.reason).toBe("vm 900 is never rebooted by an agent key");

    const otherVm = port.decide(
      request({
        resource: { key: "vm:105", ancestors: [] },
        context: { effect: "change", input: { action: "vm.reboot", vmid: 105 } },
      }),
    );
    expect(otherVm.decision).toBe("allow");
    const otherAction = port.decide(
      request({ context: { effect: "change", input: { action: "vm.start", vmid: 900 } } }),
    );
    expect(otherAction.decision).toBe("allow");
  });

  it("a call with no input (a list probe) is not caught by an argument policy", () => {
    expect(port.decide(request({ context: { effect: "change" } })).decision).toBe("allow");
  });

  it("the base policies still match a tool action through its group", () => {
    const viewer: AuthzBinding = { ...operator, role: "viewer" };
    const get = port.decide({
      principal: { kind: "user", id: "u", groups: [] },
      action: "tool:get_vm",
      group: "read",
      resource: { key: "vm:1", ancestors: [] },
      context: { effect: "read" },
      bindings: [{ ...viewer, principal: { kind: "user", id: "u" } }],
    });
    expect(get.decision).toBe("allow");
    const change = port.decide({
      principal: { kind: "user", id: "u", groups: [] },
      action: "tool:plan_change",
      group: "plan.propose",
      resource: { key: "vm:1", ancestors: [] },
      context: { effect: "change" },
      bindings: [{ ...viewer, principal: { kind: "user", id: "u" } }],
    });
    expect(change.decision).toBe("deny");
  });

  it("an agent key still cannot decide a plan through any tool action", () => {
    const d = port.decide(
      request({
        action: "tool:approve_plan",
        group: "plan.approve",
        context: { effect: "change" },
      }),
    );
    expect(d.decision).toBe("deny");
    expect(d.policyIds).toContain("forbid-agent-decides");
  });

  it("a pass-through action carries the server and tool names", () => {
    const p = createCedarAuthorization({
      extraPolicies: [
        {
          name: "ext.cedar",
          text: `@id("no-restart") forbid (principal, action == Action::"ext.change", resource)
when { context.server == "demo" && context.tool == "restart_thing" };`,
        },
      ],
    });
    expect(p.validate().ok).toBe(true);
    const base = request({ action: "ext.change", group: "change", context: { effect: "change" } });
    expect(
      p.decide({ ...base, context: { effect: "change", server: "demo", tool: "restart_thing" } })
        .decision,
    ).toBe("deny");
    expect(
      p.decide({ ...base, context: { effect: "change", server: "demo", tool: "echo" } }).decision,
    ).toBe("allow");
  });

  it("a pass-through action carries context.delegated so a policy can require it", () => {
    const p = createCedarAuthorization({
      extraPolicies: [
        {
          name: "ext.cedar",
          text: `@id("needs-delegation") forbid (principal, action == Action::"ext.change", resource)
when { context.server == "tickets" && !context.delegated };`,
        },
      ],
    });
    expect(p.validate().ok).toBe(true);
    const base = request({ action: "ext.change", group: "change", context: { effect: "change" } });
    const ctx = { effect: "change" as const, server: "tickets", tool: "close" };
    expect(p.decide({ ...base, context: ctx }).decision).toBe("deny");
    expect(p.decide({ ...base, context: { ...ctx, delegated: true } }).decision).toBe("allow");
  });
});

describe("log-only policies", () => {
  const policy = `@id("trial-no-reboot")
@mode("log-only")
@reason("trial: no reboots")
forbid (principal, action == Action::"tool:plan_change", resource)
when { context has input && context.input.action == "vm.reboot" };`;
  const port = createCedarAuthorization({ extraPolicies: [{ name: "trial.cedar", text: policy }] });
  const reboot = request({
    context: { effect: "change", input: { action: "vm.reboot", vmid: 7 } },
  });

  it("validates, never changes the decision, and says what it would have denied", () => {
    expect(port.validate().ok).toBe(true);
    const d = port.decide(reboot);
    expect(d.decision).toBe("allow");
    expect(d.wouldDeny).toEqual({ policyIds: ["trial-no-reboot"] });
    const other = port.decide(
      request({ context: { effect: "change", input: { action: "vm.start", vmid: 7 } } }),
    );
    expect(other.decision).toBe("allow");
    expect(other.wouldDeny).toBeUndefined();
  });

  it("does not report a would-deny when the enforced set already denies", () => {
    const both = createCedarAuthorization({
      extraPolicies: [
        { name: "trial.cedar", text: policy },
        {
          name: "real.cedar",
          text: `@id("real") forbid (principal, action == Action::"tool:plan_change", resource);`,
        },
      ],
    });
    const d = both.decide(reboot);
    expect(d.decision).toBe("deny");
    expect(d.policyIds).toEqual(["real"]);
    expect(d.wouldDeny).toBeUndefined();
  });

  it("refuses an unknown @mode", () => {
    const bad = createCedarAuthorization({
      extraPolicies: [
        { name: "m.cedar", text: '@id("m") @mode("shadow") forbid (principal, action, resource);' },
      ],
    });
    expect(bad.validate().errors.map((e) => e.policyId)).toContain("m");
  });
});
