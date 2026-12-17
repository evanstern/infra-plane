// The legacy adapter (ADR-0100): today's rule, and the default when IP_AUTHZ is unset. An operator
// may do everything; an agent key is limited by its tool set elsewhere, and may never decide a plan
// or manage settings. No roles, no scopes, no bindings.
import type { AuthorizationPort, AuthzDecision, AuthzRequest } from "../../ports/authorization.js";

const allow = (reason: string): AuthzDecision => ({
  decision: "allow",
  policyIds: ["legacy"],
  reason,
});

export const createLegacyAuthorization = (): AuthorizationPort => ({
  decide(request: AuthzRequest): AuthzDecision {
    if (request.principal.kind === "agent") {
      const group = request.group ?? request.action;
      const forbidden =
        group === "plan.approve" || group === "plan.reject" || group === "settings.manage";
      return forbidden
        ? { decision: "deny", policyIds: ["legacy"], reason: "an agent key cannot do that" }
        : allow("agent key");
    }
    return allow("every operator may do everything");
  },
  validate: () => ({ ok: true, errors: [] }),
  capabilities: () => ({ engine: "legacy", roles: false, policySources: [] }),
});
