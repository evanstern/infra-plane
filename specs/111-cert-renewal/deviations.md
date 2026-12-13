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

## D4. "No shell" is single-quoting inside the port's one command line (T002)

The spec 119 host-command port hands its one command text to the host's `/bin/sh -c`. The adapter
single-quotes every argv word (an embedded quote becomes `'\''`), so no word is split, expanded or
interpolated, but the host does start a shell process to run the quoted line. A transport that
execs argv without any shell would need a second SSH runner, which plan D2 rules out.

## D5. Error codes and the item key (T003)

No new error codes: a certificate no entry covers is `unsupported` (like a host with no runbook
account), an item the expiry watch does not report as a certificate is `bad-input`. The "expiry item
key" is the expiry item `id` (for example `<source>:certificate:<host>:443`), the same id the
expiry report and the Inbox item id carry. A renewal entry's `host` and the item's own `entity` are
independent: the entry says where the commands run.

## D6. How Renew reaches the plan (T004)

The Inbox item's primary action becomes "Renew" (the Health-tab link moves to the secondary slot),
only for `expiry.expiring` and `expiry.expired` items; an `expiry.upcoming` item keeps its usual
action. Renew is a link to the Expiry report with `?plan=cert.renew&item=<id>`, which plans once on
arrival (the drill and patch link pattern) and opens the plan; the report row has a Renew button
that does the same. The expiry item view gained an optional `renewable` flag, set by the expiry
service from the renewal entries (`renewableItems` option), so the Inbox needs no renewal port.

## D7. Config shape and wiring (T005)

`IP_CERT_RENEWAL_FILE` alone implies `IP_CERT_RENEWAL=file`. The file is `{ "entries": [...] }`.
`file` needs the expiry watch (`IP_EXPIRY_FILE`) and `IP_RUNBOOK_COMMANDS` (the renewal runs over the
host-command port); `fake` needs `IP_EXPIRY=fake` and is refused in production. The createApp
dependency that hands a renewal port in is named `certRenewalPort`, because `certRenewal` is the
operation-services key and the app deps are spread into the services. The e2e
(`e2e/cert-renewal.spec.ts`) needs the demo stack and was not run locally.
