// The fake adapter (ADR-0100): scripted decisions for tests. By default it allows everything an agent
// key may do and remembers the requests it saw.
import {
  type AuthorizationPort,
  type AuthzDecision,
  type AuthzRequest,
  type AuthzValidation,
  HOUSEHOLD_RESOURCE,
} from "../../ports/authorization.js";

export interface FakeAuthorization extends AuthorizationPort {
  readonly requests: AuthzRequest[];
}

/** True for a person whose every binding is the household role (ADR-0126). */
const householdOnly = (r: AuthzRequest): boolean =>
  r.bindings.length > 0 && r.bindings.every((b) => b.role === "household");

export const createFakeAuthorization = (
  rule: (request: AuthzRequest) => AuthzDecision | "allow" | "deny" = (r) => {
    // A household person may read the status page and nothing else.
    const group = r.group ?? r.action;
    if (householdOnly(r)) {
      return group === "read" && r.resource.key === HOUSEHOLD_RESOURCE ? "allow" : "deny";
    }
    return r.principal.kind === "agent" &&
      (group === "plan.approve" || group === "plan.reject" || group === "settings.manage")
      ? "deny"
      : "allow";
  },
  validation: AuthzValidation = { ok: true, errors: [] },
): FakeAuthorization => {
  const requests: AuthzRequest[] = [];
  return {
    requests,
    decide(request) {
      requests.push(request);
      const r = rule(request);
      if (typeof r !== "string") return r;
      return r === "allow"
        ? { decision: "allow", policyIds: ["fake"], reason: "fake allow" }
        : { decision: "deny", policyIds: ["fake"], reason: "fake deny" };
    },
    validate: () => validation,
    capabilities: () => ({ engine: "fake", roles: true, policySources: [] }),
  };
};
