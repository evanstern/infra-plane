// The gateway's policy port over the app's authorization service (ADR-0133 decision 5, spec 172 D6).
// A pass-through call is decided as `ext.read` or `ext.change` inside its coarse action, on the
// estate, with the server and tool names as context. Under `legacy` it allows, as today.
import type { Actor } from "@infra-plane/contracts";
import {
  type AuthorizationService,
  type Actor as CoreActor,
  ESTATE_RESOURCE,
} from "@infra-plane/core";
import type { GatewayPolicyPort } from "@infra-plane/gateway";

export const createGatewayPolicy = (authz: AuthorizationService): GatewayPolicyPort => ({
  async decide(principal: Actor, action, context) {
    if (!authz.enforcing) return { allowed: true, policyIds: [], reason: null, enforcing: false };
    const group = action === "ext.change" ? "change" : "read";
    const d = await authz.check(
      principal as CoreActor,
      action,
      ESTATE_RESOURCE,
      {
        effect: group,
        reversible: true,
        taint: "clean",
        server: context.server,
        tool: context.tool,
        delegated: context.delegated ?? false,
      },
      group,
    );
    const allowed = d.decision === "allow";
    return {
      allowed,
      policyIds: d.policyIds,
      reason: allowed ? null : authz.refusal(group, ESTATE_RESOURCE, d).message,
      ...(d.wouldDeny ? { wouldDeny: d.wouldDeny.policyIds } : {}),
      enforcing: true,
    };
  },
});
