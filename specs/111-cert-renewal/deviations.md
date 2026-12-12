# Deviations: spec 111 (TASK-133)

## D1. Package placement (T001, T002)

No new workspace packages. The fake adapter (`createFakeCertRenewal`) lives in `packages/expiry-fake`,
because a fake renewal must move a date in the fake expiry source and that keeps boundaries simple
(plan D1 allows it). The `command` adapter lives in `packages/host-ssh` next to the SSH host-command
adapter it composes with, and its tests use that package's local SSH server pattern.

## D2. Account is `runbook` only (T002)

Spec R2 says the entry names `runbook` or `patch`. The host-command port that spec 119 built (plan D2:
reuse it, no second SSH runner) only reaches a host's `runbook` account; the `patch` adapter runs one
fixed script and cannot run argv lists. The entry schema therefore accepts `account: "runbook"` only.

## D3. Contracts, tables and the timeline kind landed in T001

The new plan action `cert.renew`, the `cert-renewal` preview kind and the `cert.renewed` timeline kind
are contract changes that every exhaustive table in core (risk, plan display, gate switches) needs to
compile, so the contracts and those table rows are part of the T001 commit; the family itself is T003.
