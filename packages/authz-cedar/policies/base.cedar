// infra-plane base policy set (ADR-0100 decisions 4 to 6, spec 113 D5 to D8).
//
// Three role templates are linked once per role binding: the binding's id is the linked policy's
// id, so a decision names the binding that granted it. A deployment adds its own policies with
// IP_AUTHZ_POLICY_FILE; a forbid below always wins over a permit.

// owner: everything, including Settings and access management.
@id("role-owner")
permit (principal in ?principal, action, resource in ?resource);

// operator: read, record, change and every plan action, within the bound scope. Not Settings.
@id("role-operator")
permit (
  principal in ?principal,
  action in [
    Action::"read",
    Action::"record",
    Action::"change",
    Action::"plan.propose",
    Action::"plan.approve",
    Action::"plan.apply",
    Action::"plan.reject"
  ],
  resource in ?resource
);

// viewer: read within the bound scope.
@id("role-viewer")
permit (principal in ?principal, action in Action::"read", resource in ?resource);

// household (ADR-0126): read the household status page and nothing else. The resource is fixed,
// so the template has no resource slot; the adapter links it once per binding.
@id("role-household")
permit (principal in ?principal, action in Action::"read", resource == Resource::"household-status");

// An agent key never decides a plan and never manages Settings, whatever its role.
@id("forbid-agent-decides")
@reason("an agent key cannot approve or reject a plan or manage settings")
forbid (
  principal is AgentKey,
  action in [Action::"plan.approve", Action::"plan.reject", Action::"settings.manage"],
  resource
);

// Tier caps (ADR-0100 decision 5): read-only keys may only read.
@id("tier-read-only")
@reason("this agent key is read-only")
forbid (principal is AgentKey, action, resource)
when { principal.tier == "read-only" && context.effect != "read" && context.effect != "ui" };

// Reversible keys may also record and make changes that can be undone.
@id("tier-reversible")
@reason("this agent key may not make changes that cannot be undone")
forbid (principal is AgentKey, action, resource)
when {
  principal.tier == "reversible" && context.effect == "change" &&
  (!context.reversible || context.destructive)
};

// The person who proposed a destructive plan cannot approve it while another owner, or an operator
// with the plan's target in scope, could. The service counts them into context.otherApprovers (a
// group binding counts as one: its members cannot be listed). With none, the proposer may approve
// and the approval is recorded and audited as a self-approval (ADR-0100 decision 6).
@id("forbid-self-approval")
@reason("the person who proposed a destructive plan cannot approve it while another owner or operator can")
forbid (principal, action in Action::"plan.approve", resource)
when { context.destructive && context.proposedBySelf && context.otherApprovers > 0 };

// The sandbox (ADR-0136, spec 181): `sandbox.open` is a member of `change`, so the operator and owner
// roles above allow it. `sandbox.open.elevated` (an agent key, or limits over the defaults) is in no
// group: only the owner role and a policy a deployment writes allow it, so the default for an agent
// is a refusal. docs/sandbox/README.md has an example.
