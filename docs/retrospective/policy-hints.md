# Retrospective miner: policy hints

Id: `policy-hints`. Enable with `IP_RETRO_MINERS=policy-hints`; see
[the retrospective](../retrospective.md). The design is `specs/184-retro-policy-hints/`. The
decisions it reads are those of ADR-0133 (Cedar decides each tool call) and ADR-0100; the plans it
reads follow ADR-0130 (Approve and run). To write a policy yourself, see
[write a policy](../help/write-a-policy.md).

A hint is a suggestion and nothing more. **Accepting a hint never writes a policy.** There is no
code path from a hint to a policy file or a role binding.

## What it looks for

**Repeated denials (a missing permit).** Audit rows `authz.denied` (a refused call) and
`authz.would_deny` (a call a log-only policy would have refused) are grouped by principal, action
and resource. When several resources share a parent (stacks or workloads of one host) and at least
two ids are denied, they are grouped at the host. A group of at least `IP_RETRO_HINT_DENY_MIN`
denials on at least 2 different days becomes the finding "Missing permit?". Its facts are the
principal, action, resource (or group), count, days, the policy ids that denied and whether any
was log-only.

A denial that names policy ids was decided by a `forbid`, and a forbid wins over any permit. Such a
group is reported as "blocked by forbid `<id>`" and gets **no** snippet, because a permit would be
overridden.

**Unchanged approvals (a candidate for agent autonomy).** Plans that are not destructive (the plan's
own flag and the risk table, as the gate reads them) with the same action and target kind, approved
without edits (the plan version at approval is still the version it was proposed at) and applied
successfully at least `IP_RETRO_HINT_APPROVE_MIN` times, with no rejection of that action and target
kind in the window, become "Candidate for agent autonomy (TASK-78)". Facts: action, target kind,
count, approvers and the median approval delay. Agent autonomy does not exist yet; this is only a
note for when it does.

| Variable                    | Default | Meaning                                                       |
| --------------------------- | ------- | ------------------------------------------------------------- |
| `IP_RETRO_HINT_DENY_MIN`    | `5`     | Denials of one request before a missing-permit hint (2-1000). |
| `IP_RETRO_HINT_APPROVE_MIN` | `10`    | Unchanged approvals before an autonomy hint (2-1000).         |

Evidence is the decision audit rows, newest first, at most 20.

## The snippet

For a missing permit the code builds a `permit` with the principal, action and resource constraints
from the facts. Before the finding is filed, the snippet is validated against the generated Cedar
schema (the same check that guards a policy file at start-up). A snippet that fails validation, or
that cannot be checked, is dropped, and the finding is kept as text only. For an autonomy candidate
the snippet is a commented-out example.

## What accepting does

Accepting marks the hint **Noted** and records who noted it and when. The review page shows the
explanation and the snippet in a block you can copy. If you want the policy, add it to your own
policy file (`IP_AUTHZ_POLICY_FILE`) yourself, ideally with `@mode("log-only")` first. Dismiss works
as for any proposal.
