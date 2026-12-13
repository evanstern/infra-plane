// The fake adapter (ADR-0100): scripted decisions for tests. By default it allows everything an agent
// key may do and remembers the requests it saw.
import type {
  AuthorizationPort,
  AuthzDecision,
  AuthzRequest,
  AuthzValidation,
} from "../../ports/authorization.js";

export interface FakeAuthorization extends AuthorizationPort {
  readonly requests: AuthzRequest[];
}

export const createFakeAuthorization = (
  rule: (request: AuthzRequest) => AuthzDecision | "allow" | "deny" = (r) =>
    r.principal.kind === "agent" &&
    (r.action === "plan.approve" || r.action === "plan.reject" || r.action === "settings.manage")
      ? "deny"
      : "allow",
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
