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

const POLICY = `@id("no-vm-104-reboot")
@reason("vm 104 is never rebooted by an agent key")
forbid (principal is AgentKey, action == Action::"tool:plan_change", resource)
when { context has input && context.input.action == "vm.reboot" && context.input has vmid && context.input.vmid == 104 };`;

const request = (over: Partial<AuthzRequest> & Pick<AuthzRequest, "context">): AuthzRequest => ({
  principal: { kind: "agent", id: "key-1", tier: "destructive" },
  action: "tool:plan_change",
  group: "plan.propose",
  resource: { key: "vm:104", ancestors: [] },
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
      request({ context: { effect: "change", input: { action: "vm.reboot", vmid: 104 } } }),
    );
    expect(denied.decision).toBe("deny");
    expect(denied.policyIds).toEqual(["no-vm-104-reboot"]);
    expect(denied.reason).toBe("vm 104 is never rebooted by an agent key");

    const otherVm = port.decide(
      request({
        resource: { key: "vm:105", ancestors: [] },
        context: { effect: "change", input: { action: "vm.reboot", vmid: 105 } },
      }),
    );
    expect(otherVm.decision).toBe("allow");
    const otherAction = port.decide(
      request({ context: { effect: "change", input: { action: "vm.start", vmid: 104 } } }),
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
});
