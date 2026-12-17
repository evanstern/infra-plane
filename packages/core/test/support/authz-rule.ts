// A small stand-in for a role-enforcing adapter, for core tests that cannot import the Cedar
// package: the same role model, evaluated directly over the bindings in the request.
import type { AuthzDecision, AuthzRequest } from "../../src/index.js";

const OPERATOR_ACTIONS = new Set([
  "read",
  "record",
  "change",
  "plan.propose",
  "plan.approve",
  "plan.apply",
  "plan.reject",
]);

export const roleRule = (req: AuthzRequest): AuthzDecision => {
  const { principal, resource, context } = req;
  // A tool action decides as the coarse group it belongs to (ADR-0133).
  const action = req.group ?? req.action;
  if (principal.kind === "agent") {
    if (action === "plan.approve" || action === "plan.reject" || action === "settings.manage") {
      return { decision: "deny", policyIds: ["forbid-agent-decides"], reason: "agent" };
    }
    const eff = context.effect ?? "change";
    if (principal.tier === "read-only" && eff !== "read" && eff !== "ui") {
      return {
        decision: "deny",
        policyIds: ["tier-read-only"],
        reason: "this agent key is read-only",
      };
    }
    if (principal.tier === "reversible" && eff === "change" && context.reversible === false) {
      return { decision: "deny", policyIds: ["tier-reversible"], reason: "not reversible" };
    }
  }
  if (
    action === "plan.approve" &&
    context.destructive &&
    context.proposedBySelf &&
    (context.otherApprovers ?? 1) > 0
  ) {
    return {
      decision: "deny",
      policyIds: ["forbid-self-approval"],
      reason:
        "the person who proposed a destructive plan cannot approve it while another owner or operator can",
    };
  }
  const chain = new Set(["estate", resource.key, ...resource.ancestors]);
  for (const b of req.bindings) {
    const covers = b.role === "household" || b.scope === "all" || b.scope.some((k) => chain.has(k));
    if (!covers) continue;
    const ok =
      b.role === "owner" ||
      (b.role === "operator" && OPERATOR_ACTIONS.has(action)) ||
      (b.role === "viewer" && action === "read") ||
      // The household role reads the one status page and nothing else (ADR-0126).
      (b.role === "household" && action === "read" && resource.key === "household-status");
    if (ok) return { decision: "allow", policyIds: [b.id], reason: "allowed" };
  }
  return { decision: "deny", policyIds: [], reason: "" };
};
