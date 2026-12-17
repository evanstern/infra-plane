# Authorization: who may do what

infra-plane can tell several people and several agent keys apart. Each holds a role over a
scope, and one decision point checks every action. Decision record: ADR-0100. Spec: 113.

## Two engines

`IP_AUTHZ` picks the engine.

- `legacy` (default). Any signed-in operator (the group or subjects of ADR-0013) may do
  everything, as before. Agent keys are held back from approving plans and from Settings.
  Nothing else changes.
- `cedar`. Roles and policies decide. The Cedar engine is embedded; nothing else runs.

The engine sits behind a port, so another one can replace Cedar without touching the rest.

## Roles

| Role      | May do                                                                        |
| --------- | ----------------------------------------------------------------------------- |
| owner     | Everything, including Settings, agent keys and role bindings                  |
| operator  | Read, record, change and every plan action (propose, approve, apply, reject)  |
| viewer    | Read                                                                          |
| household | The household status page only (ADR-0126); no estate, Inbox, chat or Settings |

The `household` role is not a rung of that ladder. It covers one fixed resource, the household
status page ([`household-status.md`](household-status.md)), so its binding scope is always `all`.
A household person is admitted at sign-in by the binding alone, is sent to `/status` by the
web app, and is refused every other read, lists included. An agent key cannot hold it, and
`IP_AUTHZ=legacy` has no household members.

Only owners manage Settings, agent keys and bindings. Settings, Credentials is owner-only too. Operators
and viewers see a Settings page that says so.

Every plan action is a change under these rules, a `host.command` plan from a runbook included: it
is scoped to the host or VM it runs on, and only an operator's run can propose it. Approving a plan
from the assistant (ADR-0080) goes through the same approve check as the plan page.

## Scopes

A binding says who holds a role, and over what: `all`, or a list of entity keys. A key covers the
entity and everything under it.

| Key                        | Covers                                           |
| -------------------------- | ------------------------------------------------ |
| `node:<node>`              | The node and its VMs, and what runs on them      |
| `vm:<vmid>`                | The VM and the runtime host on it                |
| `host:<host>`              | A runtime host with no VM                        |
| `stack:<host>/<stack>`     | The stack and its workloads                      |
| `workload:<host>/<id>`     | One workload                                     |
| `instance:<instance>`      | A storage instance and its shares                |
| `share:<instance>/<share>` | One share                                        |
| `service:<name>`           | A catalog service, placed where the catalog says |

An action with no entity (for example a question to the assistant) is on the whole estate. For
those, an operator needs a binding with scope `all`. Lists are served to anyone with a binding,
then filtered to what the person may read: the estate tree, inventory, Inbox, Timeline, audit
log, search, runbook runs and agent runs.

## Principals

- A person is their OIDC subject. Groups come from the groups claim at sign-in. A person may
  sign in if they match the operator settings or hold any binding.
- An agent key is its id. It has a tier and, optionally, bindings. A key with no binding is an
  operator over everything, capped by its tier.
- `system` (schedules) may propose and run; it never approves or rejects a plan.

## Agent key tiers

| Tier          | Allows                                                |
| ------------- | ----------------------------------------------------- |
| `read-only`   | Read tools. The default for new keys                  |
| `reversible`  | Also record, and change operations that can be undone |
| `destructive` | Everything the key's binding and tool set allow       |

The tier is checked on the server, even when a hidden tool is called. MCP `tools/list` hides the
tools a key's tier forbids. An agent never approves or rejects a plan, and never manages Settings.
A key made before tiers existed takes the tier that keeps what its tool set allowed.

## Approving plans

Owners and in-scope operators approve. The person who proposed a destructive plan (a destructive
hint or a risky step, ADR-0041) cannot approve it while another approver exists: another owner,
or an operator whose scope covers the plan's target. A group binding counts through its members
who have signed in (ADR-0102): another person whose groups at their last sign-in include an
approving group is another approver. A non-destructive plan can be self-approved. The plan page says why a decision is refused.

When no one else could approve, the proposer may approve their own destructive plan. The plan page
says "You are the only approver for this plan; your approval is recorded as a self-approval." The
approval carries `selfApproved` with the reason "no other approver", and the audit entry of the
approval carries `selfApproved: true`. This is what a single-owner site sees, whether the owner is
seeded by subject (`IP_OIDC_OPERATOR_SUBJECTS`) or by group (`IP_OIDC_OPERATOR_GROUP`).

## Refusals and the audit log

A refusal returns `authz.denied` (403). The message names the missing role or scope and never
lists other people's bindings. Removing or downgrading the last owner returns `authz.last_owner`
(409). Every denial is in the audit log as `authz.denied`, with the action, the resource and
the deciding policy ids.

## Setting up

1. Set `IP_AUTHZ=cedar`. Keep `IP_OIDC_OPERATOR_GROUP` or `IP_OIDC_OPERATOR_SUBJECTS`: at the
   first start they become owner bindings if no owner exists, so no one is locked out.
2. Optional: `IP_AUTHZ_BINDINGS_FILE`, a JSON array of bindings to seed (idempotent):

   ```json
   [
     { "principal": { "kind": "user", "id": "subject-of-a-person" }, "role": "viewer", "scope": "all" },
     {
       "principal": { "kind": "group", "id": "media" },
       "role": "operator",
       "scope": ["stack:docker-example-01/shop"]
     }
   ]
   ```

3. Optional: `IP_AUTHZ_POLICY_FILE`, extra Cedar policies. A file that does not validate stops
   startup and names the policy.
4. Start, sign in as an owner, and open Settings, People and access. Add, edit or remove
   bindings there. Use Check access to ask what a person, group or key may do on a resource;
   it shows the decision and the deciding policies, and changes nothing.
5. On Agent keys, pick each key's tier.

## The schema and base policies

Both ship in `packages/authz-cedar/policies/`.

- `generated.cedarschema` (generated from the tools; see [`help/write-a-policy.md`](help/write-a-policy.md)):
  one action per tool, `tool:<name>`, inside the coarse action below, plus `ext.read` and
  `ext.change` for pass-through tools. A policy sees the tool's arguments as `context.input`.
  Write `action in Action::"change"`, never `action == Action::"change"`: `==` on a coarse action
  stops the start-up (ADR-0133).
- `schema.cedarschema`: `User`, `AgentKey` (with `tier`), `Group`, `Role`, and `Resource`, which
  forms the tree. Eight coarse actions: `read`, `record`, `change`, `plan.propose`, `plan.approve`,
  `plan.apply`, `plan.reject`, `settings.manage`. The context carries `effect`, `reversible`,
  `destructive`, `proposedBySelf`, `taint` and `otherApprovers` (how many other people could approve; the
  service computes it for a plan approval).
- `base.cedar`: one template per role, linked once per binding, so a decision names the binding
  that granted it; and four forbids: agents never decide plans or manage Settings, the tier
  caps, and no self-approval of a destructive plan while `otherApprovers` is above zero. A forbid always
  wins.

## Adding a policy

Write it in the file `IP_AUTHZ_POLICY_FILE` names, and give it an `@id`. A `@reason("...")` on a
forbid becomes the refusal text. For example, to keep everyone out of one VM at night:

```cedar
@id("freeze-vm-9003")
@reason("vm 9003 is frozen")
forbid (principal, action in [Action::"change", Action::"plan.apply"], resource in Resource::"vm:9003")
when { context.destructive };
```

## A household example

An owner (the person who runs the lab), a partner who may look at everything, and a teenager who
may restart the media stack and nothing else:

| Who          | Role     | Scope                           |
| ------------ | -------- | ------------------------------- |
| the owner    | owner    | `all`                           |
| the partner  | viewer   | `all`                           |
| the teenager | operator | `stack:docker-example-01/media` |

The teenager signs in and sees the media stack in the estate, Inbox and Timeline, nothing else.
A plan on another VM is refused with `authz.denied`, and the refusal is in the audit log.

## The demo

The demo runs `cedar`. `operator@example.internal` is the owner, `viewer@example.internal` is a
viewer on all, and `media@example.internal` is an operator on the shop stack, and `household@example.internal` is a
household member. The bindings are in
`deploy/demo/authz-bindings.json`. Production keeps `legacy` unless it sets `IP_AUTHZ`.
